import {
  sheetRequestSchema,
  type CellContent,
  type LoggedOperation,
  type LoggedStructureChange,
  type MissedOperations,
  type OperationRequest,
  type OperationResult,
  type RestoreRequest,
  type SavedStructureChange,
  type SheetContent,
  type SheetRequest,
  type StructureChange,
  type StructureRequest,
  type UndoRequest,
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
  returnLines,
  reverseOf,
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
  return !['SET_CONTENT', 'UNDO', 'RESTORE'].includes(request.change.type);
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
  const snapshots = new Map<number, { rows: Map<number, RowCells>; rowCount: number }>([
    [0, { rows: new Map<number, RowCells>(), rowCount }],
  ]);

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
    return log.flatMap(({ version: logged, change }): SavedStructureChange[] => {
      if (logged <= after || change.type === 'SET_CONTENT') return [];
      if (change.type !== 'RESTORE') {
        const { type, at, count } = change;
        return [{ version: logged, change: { type, at, count } }];
      }
      return change.movesLines ? [{ version: logged, change: { type: 'RESTORE' } }] : [];
    });
  }

  function save(change: LoggedOperation['change'], operationId: string, author: string) {
    version++;
    authors.set(version, author);
    snapshots.set(version, { rows: new Map(rows), rowCount });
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
          reason: carried.reason,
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

  function applyRestore(
    { operationId, change }: RestoreRequest,
    author: string,
    undoes?: number,
  ): OperationResult {
    const target = snapshots.get(change.version);
    if (!target) throw new ApiError({ code: 'NOT_FOUND' });
    const movesLines = structureChangesAfter(change.version).length > 0;
    const restored = new Map<number, RowCells>();
    for (const [row, rowCells] of target.rows) {
      const cellsNow = rows.get(row);
      restored.set(
        row,
        Object.fromEntries(
          Object.entries(rowCells).map(([column, cell]) => {
            const current = cellsNow?.[Number(column)];
            const isSame = current?.content === cell.content;
            return [column, isSame ? current : { ...cell, contentVersion: version + 1 }];
          }),
        ),
      );
    }
    const previousRowCount = rowCount;
    rows = restored;
    rowCount = target.rowCount;
    save(
      {
        type: 'RESTORE',
        version: change.version,
        rowCount,
        previousRowCount,
        movesLines,
        ...(undoes !== undefined && { undoes }),
      },
      operationId,
      author,
    );
    return { version, rejected: [] };
  }

  function contentBefore(undone: number): CellContent[] {
    return [...(snapshots.get(undone - 1)?.rows ?? [])].flatMap(([row, rowCells]) =>
      Object.entries(rowCells).map(([column, { content }]) => ({
        row,
        column: Number(column),
        content,
      })),
    );
  }

  function authorOfCell(row: number, column: number): string | undefined {
    const cell = rows.get(row)?.[column];
    return cell && authors.get(cell.contentVersion);
  }

  function write(written: CellContent[]) {
    const applied = applyChange(
      rows,
      { type: 'SET_CONTENT', cells: written },
      { baseVersion: version, version: version + 1 },
    );
    for (const [position, rowCells] of applied.changedRows) rows.set(position, rowCells);
    rowCount = grownRowCount(
      rowCount,
      applied.accepted.map(({ row }) => row),
    );
    return applied.accepted;
  }

  function move(change: StructureChange) {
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
  }

  function refused(names: string[]): OperationResult {
    return {
      version,
      rejected: [],
      refusal: { code: 'CHANGED_MEANWHILE', changedBy: [...new Set(names)] },
    };
  }

  function undoCells(
    { operationId, allOrNothing, change: { version: undoes } }: UndoRequest,
    written: CellContent[],
    author: string,
  ): OperationResult {
    const later = structureChangesAfter(undoes);
    const before = contentBefore(undoes);
    const rejected: Rejection[] = [];
    const returned: CellContent[] = [];
    for (const cell of written) {
      const carried = carryCell(cell, later);
      if ('deletedAt' in carried) {
        const changedBy = authors.get(carried.deletedAt) ?? 'unknown';
        rejected.push({ ...cell, changedBy, reason: carried.reason });
        continue;
      }
      const { row, column, content } = carried.cell;
      const current = rows.get(row)?.[column]?.content ?? '';
      const owner = authorOfCell(row, column);
      if (current !== content || (owner !== undefined && owner !== author)) {
        rejected.push({ row, column, content: current, changedBy: owner ?? 'unknown' });
        continue;
      }
      const earlier = before.find((one) => one.row === cell.row && one.column === cell.column);
      const old = carryCell({ ...cell, content: earlier?.content ?? '' }, later);
      if ('cell' in old) returned.push(old.cell);
    }
    if (returned.length === 0 || (allOrNothing && rejected.length > 0)) {
      return { version, rejected };
    }
    save({ type: 'SET_CONTENT', cells: write(returned), undoes }, operationId, author);
    return { version, rejected };
  }

  function undoInsert(
    { operationId, change: { version: undoes } }: UndoRequest,
    inserted: StructureChange,
    author: string,
  ): OperationResult {
    const later = structureChangesAfter(undoes);
    const change = carryStructureChange(reverseOf(inserted), later);
    if (change === 'ALREADY_DELETED') return { version, rejected: [] };
    if (change === 'CHANGED_INSIDE') {
      return refused([authors.get(versionThatSplit(reverseOf(inserted), later)) ?? 'unknown']);
    }
    const byOthers = cells().flatMap((cell) => {
      const owner = authorOfCell(cell.row, cell.column);
      const isRemoved = positionAfter(change, cell) === null && cell.content !== '';
      return isRemoved && owner !== undefined && owner !== author ? [owner] : [];
    });
    if (byOthers.length > 0) return refused(byOthers);
    move(change);
    save({ ...change, undoes }, operationId, author);
    return { version, rejected: [] };
  }

  function undoDelete(
    { operationId, change: { version: undoes } }: UndoRequest,
    deleted: StructureChange,
    author: string,
  ): OperationResult {
    if (log.some(({ change }) => change.undoes === undoes)) return { version, rejected: [] };
    const previous = contentBefore(undoes).filter(
      (cell) =>
        positionAfter(deleted, cell) === null ||
        followStructureChange(cell.content, deleted) !== cell.content,
    );
    const later = structureChangesAfter(undoes);
    const lines = returnLines(deleted, previous, later);
    if (!lines) return refused(['unknown']);
    const { insert, formulas } = lines;
    if (cells().some((cell) => cell.content !== '' && positionAfter(insert, cell) === null)) {
      return { version, rejected: [], refusal: { code: 'LAST_LINE_NOT_EMPTY' } };
    }
    const shown = formulas.filter(
      (formula) =>
        rows.get(formula.shown.row)?.[formula.shown.column]?.content === formula.shown.content,
    );
    const returned = [...lines.cells, ...shown.map((formula) => formula.returned)];
    move(insert);
    write(returned);
    save({ ...insert, cells: returned, undoes } as LoggedStructureChange, operationId, author);
    return { version, rejected: [] };
  }

  function applyUndo(request: UndoRequest, author: string): OperationResult {
    const undone = request.change.version;
    const entry = log.find((operation) => operation.version === undone);
    if (!entry || authors.get(undone) !== author) throw new ApiError({ code: 'NOT_FOUND' });
    const { change } = entry;
    if (change.type === 'SET_CONTENT') return undoCells(request, change.cells, author);
    if (change.type !== 'RESTORE') {
      const { type, at, count } = change;
      const lines = { type, at, count };
      return isInsert(lines)
        ? undoInsert(request, lines, author)
        : undoDelete(request, lines, author);
    }
    const byOthers = [...authors].flatMap(([later, name]) =>
      later > undone && name !== author ? [name] : [],
    );
    if (byOthers.length > 0) return refused(byOthers);
    return applyRestore(
      { operationId: request.operationId, change: { type: 'RESTORE', version: undone - 1 } },
      author,
      undone,
    );
  }

  function applyRequest(request: SheetRequest, author: string): OperationResult {
    if (request.change.type === 'RESTORE') {
      return applyRestore(request as RestoreRequest, author);
    }
    if (request.change.type === 'UNDO') return applyUndo(request as UndoRequest, author);
    const edit = request as OperationRequest | StructureRequest;
    const addressedAt = edit.addressedAt ?? edit.baseVersion;
    if (structureChangesAfter(addressedAt).length > MISSED_STRUCTURE_CHANGES_MAX) {
      throw new ApiError({ code: 'SHEET_OUTDATED' });
    }
    return isStructureRequest(edit) ? applyStructure(edit, author) : applyCells(edit, author);
  }

  function apply(sent: SheetRequest, author: string) {
    const request = sheetRequestSchema.parse(sent);
    const repeated = answers.get(request.operationId);
    if (repeated) return repeated;
    const answer = applyRequest(request, author);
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
      const isReloadNeeded =
        operations.length > MISSED_OPERATIONS_MAX ||
        operations.some(({ change }) => change.type === 'RESTORE');
      return {
        version,
        operations: isReloadNeeded ? [] : operations,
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
