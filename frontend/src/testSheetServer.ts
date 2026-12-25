import type {
  AcceptedOperation,
  CellContent,
  MissedOperations,
  OperationRequest,
  OperationResult,
  SheetContent,
} from '@gridly/shared/contracts';
import {
  applyChange,
  grownRowCount,
  MISSED_OPERATIONS_MAX,
  type RowCells,
} from '@gridly/shared/document';

export const TEST_SHEET_ID = '3f0d5c1e-8a53-4a55-9d0b-0b8f5f3a7c11';

export interface TestSheetServer {
  readonly version: number;
  readonly rowCount: number;
  apply: (request: OperationRequest, author: string) => OperationResult;
  editBy: (author: string, cell: CellContent) => OperationResult;
  fetchMissed: (after: number) => MissedOperations;
  load: (role?: SheetContent['role']) => SheetContent;
  contentOf: (row: number, column: number) => string | undefined;
  cells: () => CellContent[];
  onAccepted: (listener: (operation: AcceptedOperation) => void) => void;
}

export function createTestSheetServer(): TestSheetServer {
  const rows = new Map<number, RowCells>();
  const log: AcceptedOperation[] = [];
  const answers = new Map<string, OperationResult>();
  const authors = new Map<number, string>();
  const listeners: ((operation: AcceptedOperation) => void)[] = [];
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

  function apply(
    { operationId, baseVersion, allOrNothing, change }: OperationRequest,
    author: string,
  ) {
    const repeated = answers.get(operationId);
    if (repeated) return repeated;
    const applied = applyChange(rows, change, { baseVersion, version: version + 1, allOrNothing });
    const rejected = applied.rejected.map(({ row, column, content, contentVersion }) => ({
      row,
      column,
      content,
      changedBy: authors.get(contentVersion) ?? 'unknown',
    }));
    if (applied.accepted.length > 0) {
      version++;
      authors.set(version, author);
      for (const [position, rowCells] of applied.changedRows) rows.set(position, rowCells);
      rowCount = grownRowCount(
        rowCount,
        applied.accepted.map(({ row }) => row),
      );
      const operation = {
        version,
        operationId,
        change: { type: 'SET_CONTENT' as const, cells: applied.accepted },
      };
      log.push(operation);
      for (const listener of listeners) listener(operation);
    }
    const answer = { version, rejected };
    answers.set(operationId, answer);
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
          change: { type: 'SET_CONTENT', cells: [cell] },
        },
        author,
      ),
    fetchMissed(after) {
      const operations = log.filter((operation) => operation.version > after);
      return {
        version,
        operations: operations.length > MISSED_OPERATIONS_MAX ? [] : operations,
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
