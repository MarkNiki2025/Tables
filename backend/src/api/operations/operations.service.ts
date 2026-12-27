import { Injectable } from '@nestjs/common';
import type { LoggedOperation } from '@gridly/shared/contracts';
import { MISSED_OPERATIONS_MAX, MISSED_STRUCTURE_CHANGES_MAX } from '@gridly/shared/document';
import { parseFormula, type FormulaProblem } from '@gridly/shared/formula';
import { AccessService } from '#internal/access/access.service.js';
import { RealtimeService } from '#api/realtime/realtime.service.js';
import { ApiException } from '#common/filters/api.exception.js';
import type { Prisma } from '#generated/prisma/client.js';
import { PrismaService } from '#infra/prisma/prisma.service.js';
import type { MissedLogDto } from './dto/missed-log.dto.js';
import type { MissedOperationsQueryDto } from './dto/missed-operations-query.dto.js';
import type { OperationResultDto } from './dto/operation-result.dto.js';
import type { SheetRequestDto } from './dto/sheet-request.dto.js';
import { repeatCells, saveCells } from './utils/cell-operation.js';
import { repeatColumnWidth, saveColumnWidth } from './utils/column-width-operation.js';
import { StructureRefusedError } from './utils/follow-formulas.js';
import {
  findOwnOperation,
  invalid,
  lockSheet,
  readOperations,
  readOwnChange,
  readStructureChanges,
  type LockedSheet,
  type Outcome,
} from './utils/operation-log.js';
import { rebuildVersion, type RebuiltVersion } from './utils/rebuild-version.js';
import { repeatRestore, saveRestore } from './utils/restore-operation.js';
import { KeyedQueue } from './utils/keyed-queue.js';
import { repeatStructure, saveStructure } from './utils/structure-operation.js';
import { repeatUndo, saveUndo } from './utils/undo-operation.js';

const OPERATION_TIMEOUT_MS = 20_000;
const MISSED_CELLS_MAX = 20_000;
const MISSED_OPERATIONS_PAGE = 10;

type CellRequest = Extract<SheetRequestDto, { change: { type: 'SET_CONTENT' } }>;
type ColumnWidthRequest = Extract<SheetRequestDto, { change: { type: 'SET_COLUMN_WIDTH' } }>;
type UndoRequest = Extract<SheetRequestDto, { change: { type: 'UNDO' } }>;
type RestoreRequest = Extract<SheetRequestDto, { change: { type: 'RESTORE' } }>;

@Injectable()
export class OperationsService {
  private readonly queue = new KeyedQueue();

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly realtime: RealtimeService,
  ) {}

  async listMissed(sheetId: string, { after }: MissedOperationsQueryDto): Promise<MissedLogDto> {
    const sheet = await this.prisma.sheet.findUnique({
      where: { id: sheetId },
      select: { version: true },
    });
    if (!sheet) throw new ApiException({ code: 'NOT_FOUND' });
    const { version } = sheet;
    if (after > version) throw invalid('after');

    const structureChanges = await readStructureChanges(this.prisma, sheetId, {
      after,
      upTo: version,
    });
    const isTooMuch =
      version - after > MISSED_OPERATIONS_MAX ||
      structureChanges.length > MISSED_STRUCTURE_CHANGES_MAX;
    const operations = isTooMuch ? [] : await this.readMissed(sheetId, after, version);
    return { version, operations, structureChanges };
  }

  async apply(
    sheetId: string,
    userId: string,
    request: SheetRequestDto,
    signal: AbortSignal,
  ): Promise<OperationResultDto> {
    if (isCellRequest(request)) refuseBrokenFormulas(request);

    const rebuilt = await this.rebuildFor(sheetId, userId, request, signal);
    const { result, accepted } = await this.queue.run(sheetId, () =>
      this.applyInTransaction(sheetId, userId, request, rebuilt),
    );
    if (accepted) this.realtime.sendOperation(sheetId, accepted);
    return result;
  }

  private async rebuildFor(
    sheetId: string,
    userId: string,
    { operationId, change }: SheetRequestDto,
    signal: AbortSignal,
  ): Promise<RebuiltVersion | null> {
    if (change.type !== 'UNDO' && change.type !== 'RESTORE') return null;
    if (await findOwnOperation(this.prisma, sheetId, userId, operationId)) return null;
    if (change.type === 'RESTORE')
      return rebuildVersion(this.prisma, sheetId, change.version, signal);
    const undone = await readOwnChange(this.prisma, sheetId, userId, change.version);
    if (undone.type !== 'RESTORE') return null;
    return rebuildVersion(this.prisma, sheetId, change.version - 1, signal);
  }

  private async applyInTransaction(
    sheetId: string,
    userId: string,
    request: SheetRequestDto,
    rebuilt: RebuiltVersion | null,
  ): Promise<Outcome> {
    let version = 0;
    try {
      return await this.prisma.$transaction(
        async (transaction) => {
          const sheet = await lockSheet(transaction, sheetId);
          version = sheet.version;
          await this.access.requireRole(sheetId, userId, 'EDITOR', transaction);
          return applyRequest(transaction, sheet, userId, request, rebuilt);
        },
        { timeout: OPERATION_TIMEOUT_MS },
      );
    } catch (error) {
      if (!(error instanceof StructureRefusedError)) throw error;
      return { result: { version, rejected: [], refusal: error.refusal } };
    }
  }

  private async readMissed(
    sheetId: string,
    after: number,
    version: number,
  ): Promise<LoggedOperation[]> {
    const operations: LoggedOperation[] = [];
    let cellCount = 0;
    for (let from = after; from < version; from += MISSED_OPERATIONS_PAGE) {
      const upTo = Math.min(from + MISSED_OPERATIONS_PAGE, version);
      const page = await readOperations(this.prisma, sheetId, { after: from, upTo });
      if (page.some(replacesWholeSheet)) return [];
      cellCount += page.reduce((count, operation) => count + changedCellCount(operation), 0);
      if (cellCount > MISSED_CELLS_MAX) return [];
      operations.push(...page);
    }
    return operations;
  }
}

function replacesWholeSheet({ change }: LoggedOperation): boolean {
  return change.type === 'RESTORE' || change.type === 'IMPORT';
}

function changedCellCount({ change }: LoggedOperation): number {
  return change.type === 'SET_CONTENT' ? change.cells.length + (change.formats?.length ?? 0) : 0;
}

function isCellRequest(request: SheetRequestDto): request is CellRequest {
  return request.change.type === 'SET_CONTENT';
}

function isColumnWidthRequest(request: SheetRequestDto): request is ColumnWidthRequest {
  return request.change.type === 'SET_COLUMN_WIDTH';
}

function isUndoRequest(request: SheetRequestDto): request is UndoRequest {
  return request.change.type === 'UNDO';
}

function isRestoreRequest(request: SheetRequestDto): request is RestoreRequest {
  return request.change.type === 'RESTORE';
}

async function applyRequest(
  transaction: Prisma.TransactionClient,
  sheet: LockedSheet,
  userId: string,
  request: SheetRequestDto,
  rebuilt: RebuiltVersion | null,
): Promise<Outcome> {
  const saved = await findOwnOperation(transaction, sheet.id, userId, request.operationId);
  if (isCellRequest(request)) {
    if (!saved) return saveCells(transaction, sheet, userId, request);
    const { version, change } = saved;
    if (change.type !== 'SET_CONTENT') throw invalid('operationId');
    return repeatCells(transaction, sheet, request, { version, change });
  }
  if (isColumnWidthRequest(request)) {
    return saved
      ? repeatColumnWidth(transaction, sheet, request, saved)
      : saveColumnWidth(transaction, sheet, userId, request);
  }
  if (isRestoreRequest(request)) {
    if (saved) return repeatRestore(request.change.version, saved);
    const { operationId } = request;
    return saveRestore(transaction, sheet, { operationId, userId }, requireRebuilt(rebuilt));
  }
  if (isUndoRequest(request)) {
    const { operationId, change } = request;
    if (saved) return repeatUndo(change.version, saved);
    const undone = await readOwnChange(transaction, sheet.id, userId, change.version);
    if (undone.type === 'IMPORT') throw invalid('version');
    if (undone.type !== 'RESTORE') return saveUndo(transaction, sheet, userId, request, undone);
    const restoration = { operationId, userId, undoes: change.version };
    return saveRestore(transaction, sheet, restoration, requireRebuilt(rebuilt));
  }
  return saved
    ? repeatStructure(transaction, sheet, request, saved)
    : saveStructure(transaction, sheet, userId, request);
}

function requireRebuilt(rebuilt: RebuiltVersion | null): RebuiltVersion {
  if (!rebuilt) throw new Error('The version to restore was not rebuilt');
  return rebuilt;
}

function refuseBrokenFormulas({ change }: CellRequest): void {
  for (const { content } of change.cells) {
    if (!content.startsWith('=')) continue;
    const parsed = parseFormula(content);
    if (!parsed.ok) throw brokenFormula(parsed.problem);
  }
}

function brokenFormula(problem: FormulaProblem): ApiException {
  return new ApiException(
    problem.code === 'FORMULA_SYNTAX'
      ? { code: problem.code, params: { position: problem.position } }
      : { code: problem.code },
  );
}
