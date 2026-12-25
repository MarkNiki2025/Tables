import { Injectable } from '@nestjs/common';
import { sheetChangeSchema, type AcceptedOperation } from '@gridly/shared/contracts';
import {
  applyChange,
  grownRowCount,
  MISSED_OPERATIONS_MAX,
  rowCellsSchema,
  type RejectedCell,
  type RowCells,
  type SheetRows,
} from '@gridly/shared/document';
import { parseFormula, type FormulaProblem } from '@gridly/shared/formula';
import { AccessService } from '#api/access/access.service.js';
import { RealtimeService } from '#api/realtime/realtime.service.js';
import { ApiException } from '#common/filters/api.exception.js';
import type { Prisma } from '#generated/prisma/client.js';
import { PrismaService } from '#infra/prisma/prisma.service.js';
import type { MissedOperationsDto } from './dto/missed-operations.dto.js';
import type { MissedOperationsQueryDto } from './dto/missed-operations-query.dto.js';
import type { OperationRequestDto } from './dto/operation-request.dto.js';
import type { OperationResultDto } from './dto/operation-result.dto.js';

const OPERATION_TIMEOUT_MS = 20_000;
const MISSED_CELLS_MAX = 20_000;
const MISSED_OPERATIONS_PAGE = 10;

type Change = OperationRequestDto['change'];

interface LockedSheet {
  version: number;
  rowCount: number;
}

interface LoggedOperation {
  version: number;
  authorId: string;
  change: Prisma.JsonValue;
}

interface Outcome {
  result: OperationResultDto;
  accepted?: AcceptedOperation;
}

@Injectable()
export class OperationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly realtime: RealtimeService,
  ) {}

  async listMissed(
    sheetId: string,
    { after }: MissedOperationsQueryDto,
  ): Promise<MissedOperationsDto> {
    const sheet = await this.prisma.sheet.findUnique({
      where: { id: sheetId },
      select: { version: true },
    });
    if (!sheet) throw new ApiException({ code: 'NOT_FOUND' });
    const { version } = sheet;
    if (after > version) throw invalid('after');
    if (version - after > MISSED_OPERATIONS_MAX) return { version, operations: [] };

    const operations: AcceptedOperation[] = [];
    let cellCount = 0;
    for (let from = after; from < version; from += MISSED_OPERATIONS_PAGE) {
      const to = Math.min(from + MISSED_OPERATIONS_PAGE, version);
      const page = await this.readOperations(sheetId, from, to);
      cellCount += page.reduce((count, { change }) => count + change.cells.length, 0);
      if (cellCount > MISSED_CELLS_MAX) return { version, operations: [] };
      operations.push(...page);
    }
    return { version, operations };
  }

  async apply(
    sheetId: string,
    userId: string,
    request: OperationRequestDto,
  ): Promise<OperationResultDto> {
    refuseBrokenFormulas(request.change);

    const { result, accepted } = await this.prisma.$transaction(
      async (transaction): Promise<Outcome> => {
        const sheet = await lockSheet(transaction, sheetId);
        await this.access.requireRole(sheetId, userId, 'EDITOR', transaction);

        const { operationId } = request;
        const logged = await transaction.operation.findUnique({
          where: { sheetId_operationId: { sheetId, operationId } },
          select: { version: true, authorId: true, change: true },
        });
        return logged
          ? repeatOutcome(transaction, sheetId, userId, request, logged)
          : saveOperation(transaction, sheetId, userId, request, sheet);
      },
      { timeout: OPERATION_TIMEOUT_MS },
    );
    if (accepted) this.realtime.sendOperation(sheetId, accepted);
    return result;
  }

  private async readOperations(
    sheetId: string,
    after: number,
    last: number,
  ): Promise<AcceptedOperation[]> {
    const operations = await this.prisma.operation.findMany({
      where: { sheetId, version: { gt: after, lte: last } },
      select: { version: true, operationId: true, change: true },
      orderBy: { version: 'asc' },
    });
    return operations.map((operation) => ({
      ...operation,
      change: sheetChangeSchema.parse(operation.change),
    }));
  }
}

function refuseBrokenFormulas({ cells }: Change): void {
  for (const { content } of cells) {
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

async function lockSheet(
  transaction: Prisma.TransactionClient,
  sheetId: string,
): Promise<LockedSheet> {
  const [sheet] = await transaction.$queryRaw<LockedSheet[]>`
    SELECT "version", "rowCount" FROM "Sheet" WHERE "id" = ${sheetId}::uuid FOR UPDATE`;
  if (!sheet) throw new ApiException({ code: 'NOT_FOUND' });
  return sheet;
}

async function repeatOutcome(
  transaction: Prisma.TransactionClient,
  sheetId: string,
  userId: string,
  { operationId, baseVersion, allOrNothing, change }: OperationRequestDto,
  logged: LoggedOperation,
): Promise<Outcome> {
  if (logged.authorId !== userId) throw invalid('operationId');

  const savedChange = sheetChangeSchema.parse(logged.change);
  const saved = new Map(
    savedChange.cells.map(({ row, column, content }) => [`${row}:${column}`, content]),
  );
  const isSaved = ({ row, column, content }: Change['cells'][number]) =>
    saved.get(`${row}:${column}`) === content;
  const unsaved = { ...change, cells: change.cells.filter((cell) => !isSaved(cell)) };

  const rows = await readRows(transaction, sheetId, unsaved);
  const { accepted, rejected } = applyChange(rows, unsaved, {
    baseVersion,
    version: logged.version,
  });
  const isSameRequest =
    accepted.length === 0 &&
    change.cells.length - unsaved.cells.length === saved.size &&
    !(allOrNothing && rejected.length > 0);
  if (!isSameRequest) throw invalid('operationId');

  const { version } = logged;
  return {
    result: { version, rejected: await nameAuthors(transaction, sheetId, rejected) },
    accepted: { version, operationId, change: savedChange },
  };
}

async function saveOperation(
  transaction: Prisma.TransactionClient,
  sheetId: string,
  authorId: string,
  { operationId, baseVersion, allOrNothing, change }: OperationRequestDto,
  sheet: LockedSheet,
): Promise<Outcome> {
  refuseUnknownVersions(baseVersion, change, sheet.version);

  const version = sheet.version + 1;
  const rows = await readRows(transaction, sheetId, change);
  const applied = applyChange(rows, change, { baseVersion, version, allOrNothing });
  const rejected = await nameAuthors(transaction, sheetId, applied.rejected);
  if (applied.accepted.length === 0) return { result: { version: sheet.version, rejected } };

  const acceptedChange = { type: change.type, cells: applied.accepted };
  await writeRows(transaction, sheetId, applied.changedRows);
  const rowCount = grownRowCount(
    sheet.rowCount,
    applied.accepted.map(({ row }) => row),
  );
  await transaction.sheet.update({ where: { id: sheetId }, data: { version, rowCount } });
  await transaction.operation.create({
    data: {
      sheetId,
      version,
      operationId,
      authorId,
      change: acceptedChange,
      previous: applied.previous,
    },
  });
  return {
    result: { version, rejected },
    accepted: { version, operationId, change: acceptedChange },
  };
}

function refuseUnknownVersions(baseVersion: number, { cells }: Change, latest: number): void {
  if (baseVersion > latest) throw invalid('baseVersion');
  const unknown = cells.findIndex((cell) => (cell.baseVersion ?? 0) > latest);
  if (unknown !== -1) throw invalid(`change.cells.${unknown}.baseVersion`);
}

async function readRows(
  transaction: Prisma.TransactionClient,
  sheetId: string,
  { cells }: Change,
): Promise<SheetRows> {
  const rows = await transaction.sheetRow.findMany({
    where: { sheetId, position: { in: [...new Set(cells.map(({ row }) => row))] } },
    select: { position: true, cells: true },
  });
  return new Map(rows.map((row) => [row.position, rowCellsSchema.parse(row.cells)]));
}

async function writeRows(
  transaction: Prisma.TransactionClient,
  sheetId: string,
  rows: Map<number, RowCells>,
): Promise<void> {
  await transaction.sheetRow.deleteMany({
    where: { sheetId, position: { in: [...rows.keys()] } },
  });
  await transaction.sheetRow.createMany({
    data: [...rows].map(([position, cells]) => ({ sheetId, position, cells })),
  });
}

async function nameAuthors(
  transaction: Prisma.TransactionClient,
  sheetId: string,
  rejected: RejectedCell[],
): Promise<OperationResultDto['rejected']> {
  if (rejected.length === 0) return [];
  const operations = await transaction.operation.findMany({
    where: { sheetId, version: { in: rejected.map(({ contentVersion }) => contentVersion) } },
    select: { version: true, author: { select: { name: true } } },
  });
  const names = new Map(operations.map(({ version, author }) => [version, author.name]));
  return rejected.map(({ contentVersion, ...cell }) => {
    const changedBy = names.get(contentVersion);
    if (changedBy === undefined) throw new Error(`No operation for version ${contentVersion}`);
    return { ...cell, changedBy };
  });
}

function invalid(path: string): ApiException {
  return new ApiException({
    code: 'VALIDATION_FAILED',
    params: { fields: [{ path, code: 'INVALID_VALUE' }] },
  });
}
