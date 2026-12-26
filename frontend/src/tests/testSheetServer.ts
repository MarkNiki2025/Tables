import {
  sheetRequestSchema,
  type CellContent,
  type LoggedOperation,
  type MissedOperations,
  type OperationRequest,
  type OperationResult,
  type SavedStructureChange,
  type SheetContent,
  type SheetRequest,
  type StructureChange,
  type StructureRequest,
} from '@gridly/shared/contracts';
import {
  applyChange,
  carryCell,
  carryStructureChange,
  grownRowCount,
  isInsert,
  MISSED_OPERATIONS_MAX,
  MISSED_STRUCTURE_CHANGES_MAX,
  positionAfter,
  rowCountAfter,
  type RowCells,
} from '@gridly/shared/document';
import { followStructureChange } from '@gridly/shared/formula';
import { ApiError } from '@entities/http';

export const TEST_SHEET_ID = '3f0d5c1e-8a53-4a55-9d0b-0b8f5f3a7c11';

export interface TestSheetServer {
  readonly version: number;
  readonly rowCount: number;
  apply: (request: SheetRequest, author: string) => OperationResult;
  editBy: (author: string, cell: CellContent) => OperationResult;
  changeStructureBy: (author: string, change: StructureChange) => OperationResult;
  fetchMissed: (after: number) => MissedOperations;
  load: (role?: SheetContent['role']) => SheetContent;
  contentOf: (row: number, column: number) => string | undefined;
  cells: () => CellContent[];
  onAccepted: (listener: (operation: LoggedOperation) => void) => void;
}

type Rejection = OperationResult['rejected'][number];

function isStructureRequest(request: SheetRequest): request is StructureRequest {
  return request.change.type !== 'SET_CONTENT';
}

function versionThatSplit(change: StructureChange, later: SavedStructureChange[]): number {
  let carried: StructureChange = change;
  for (const earlier of later) {
    const next = carryStructureChange(carried, [earlier]);
    if (typeof next === 'string') return earlier.version;
    carried = next;
  }
  return 0;
}

export function createTestSheetServer(): TestSheetServer {
  let rows = new Map<number, RowCells>();
  const log: LoggedOperation[] = [];
  const answers = new Map<string, OperationResult>();
  const authors = new Map<number, string>();
  const listeners: ((operation: LoggedOperation) => void)[] = [];
  let version = 0;
  let rowCount = 1000;

  function cells(): CellContent[] {
    return [...rows]
      .flatMap(([row, rowCells]) =>
        Object.entries(rowCells).map(([column, { content }]) => ({
          row,
          column: Number(column),
          content,
        })),
      )
      .sort((one, other) => one.row - other.row || one.column - other.column);
  }

  function structureChangesAfter(after: number): SavedStructureChange[] {
    return log.flatMap(({ version: logged, change }) =>
      logged > after && change.type !== 'SET_CONTENT' ? [{ version: logged, change }] : [],
    );
  }

  function save(change: LoggedOperation['change'], operationId: string, author: string) {
    version++;
    authors.set(version, author);
    const operation = { version, operationId, change };
    log.push(operation);
    for (const listener of listeners) listener(operation);
  }

  function applyCells(
    { operationId, baseVersion, addressedAt = baseVersion, allOrNothing, change }: OperationRequest,
    author: string,
  ): OperationResult {
    const later = structureChangesAfter(addressedAt);
    const lost: Rejection[] = [];
    const sentAs = new Map<string, { row: number; column: number }>();
    const kept: OperationRequest['change']['cells'] = [];
    for (const sent of change.cells) {
      const carried = carryCell(sent, later);
      if ('deletedAt' in carried) {
        const changedBy = authors.get(carried.deletedAt) ?? 'unknown';
        lost.push({
          row: sent.row,
          column: sent.column,
          content: '',
          changedBy,
          reason: 'DELETED',
        });
        continue;
      }
      sentAs.set(`${carried.cell.row}:${carried.cell.column}`, sent);
      kept.push(carried.cell);
    }
    const applied =
      kept.length > 0
        ? applyChange(
            rows,
            { type: 'SET_CONTENT', cells: kept },
            { baseVersion, version: version + 1, allOrNothing },
          )
        : { accepted: [], rejected: [], changedRows: new Map<number, RowCells>() };
    const rejected = [
      ...lost,
      ...applied.rejected.map(({ row, column, content, contentVersion }) => ({
        ...(sentAs.get(`${row}:${column}`) ?? { row, column }),
        content,
        changedBy: authors.get(contentVersion) ?? 'unknown',
      })),
    ];
    const isRefusedWhole = allOrNothing === true && lost.length > 0;
    if (!isRefusedWhole && applied.accepted.length > 0) {
      for (const [position, rowCells] of applied.changedRows) rows.set(position, rowCells);
      rowCount = grownRowCount(
        rowCount,
        applied.accepted.map(({ row }) => row),
      );
      save({ type: 'SET_CONTENT', cells: applied.accepted }, operationId, author);
    }
    return { version, rejected };
  }

  function refusalOf(change: StructureChange, baseVersion: number): OperationResult['refusal'] {
    const removed = cells().filter((cell) => positionAfter(change, cell) === null);
    if (isInsert(change)) return removed.length > 0 ? { code: 'LAST_LINE_NOT_EMPTY' } : undefined;
    const unseen = removed.flatMap(({ row, column }) => {
      const contentVersion = rows.get(row)?.[column]?.contentVersion ?? 0;
      return contentVersion > baseVersion ? [authors.get(contentVersion) ?? 'unknown'] : [];
    });
    return unseen.length > 0
      ? { code: 'CHANGED_MEANWHILE', changedBy: [...new Set(unseen)] }
      : undefined;
  }

  function applyStructure(
    { operationId, baseVersion, addressedAt, change: requested }: StructureRequest,
    author: string,
  ): OperationResult {
    const later = structureChangesAfter(addressedAt);
    const change = carryStructureChange(requested, later);
    if (change === 'ALREADY_DELETED') return { version, rejected: [] };
    if (change === 'CHANGED_INSIDE') {
      const changedBy = [authors.get(versionThatSplit(requested, later)) ?? 'unknown'];
      return { version, rejected: [], refusal: { code: 'CHANGED_MEANWHILE', changedBy } };
    }
    const refusal = refusalOf(change, baseVersion);
    if (refusal) return { version, rejected: [], refusal };

    const shifted = new Map<number, RowCells>();
    for (const [row, rowCells] of rows) {
      for (const [column, cell] of Object.entries(rowCells)) {
        const moved = positionAfter(change, { row, column: Number(column) });
        if (!moved) continue;
        shifted.set(moved.row, {
          ...shifted.get(moved.row),
          [moved.column]: { ...cell, content: followStructureChange(cell.content, change) },
        });
      }
    }
    rows = shifted;
    rowCount = rowCountAfter(change, rowCount);
    save(change, operationId, author);
    return { version, rejected: [] };
  }

  function apply(sent: SheetRequest, author: string) {
    const request = sheetRequestSchema.parse(sent);
    const repeated = answers.get(request.operationId);
    if (repeated) return repeated;
    const addressedAt = request.addressedAt ?? request.baseVersion;
    if (structureChangesAfter(addressedAt).length > MISSED_STRUCTURE_CHANGES_MAX) {
      throw new ApiError({ code: 'SHEET_OUTDATED' });
    }
    const answer = isStructureRequest(request)
      ? applyStructure(request, author)
      : applyCells(request, author);
    answers.set(request.operationId, answer);
    return answer;
  }

  return {
    get version() {
      return version;
    },
    get rowCount() {
      return rowCount;
    },
    apply,
    editBy: (author, cell) =>
      apply(
        {
          operationId: crypto.randomUUID(),
          baseVersion: version,
          addressedAt: version,
          change: { type: 'SET_CONTENT', cells: [cell] },
        },
        author,
      ),
    changeStructureBy: (author, change) =>
      apply(
        { operationId: crypto.randomUUID(), baseVersion: version, addressedAt: version, change },
        author,
      ),
    fetchMissed(after) {
      const operations = log.filter((operation) => operation.version > after);
      return {
        version,
        operations: operations.length > MISSED_OPERATIONS_MAX ? [] : operations,
        structureChanges: structureChangesAfter(after),
      };
    },
    load: (role = 'EDITOR') => ({
      id: TEST_SHEET_ID,
      name: 'Budget',
      role,
      version,
      rowCount,
      cells: cells(),
    }),
    contentOf: (row, column) => rows.get(row)?.[column]?.content,
    cells,
    onAccepted: (listener) => listeners.push(listener),
  };
}
