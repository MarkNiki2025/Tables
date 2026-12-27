import type {
  CellFormat,
  ColumnWidths,
  FormattedCell,
  LoggedOperation,
  SavedStructureChange,
  SheetChange,
  SheetContent,
  StructureChange,
} from '@gridly/shared/contracts';
import {
  grownRowCount,
  positionAfter,
  rowCountAfter,
  widthsAfter,
  withColumnWidth,
} from '@gridly/shared/document';
import { followStructureChange } from '@gridly/shared/formula';
import { addressOf, keyOf } from '@entities/sheet/cell/address';

export type Arrival = 'applied' | 'old' | 'ahead';

export interface ServerCopy {
  readonly version: number;
  readonly rowCount: number;
  contentAt: (key: string) => string | undefined;
  formatAt: (key: string) => CellFormat | undefined;
  widthOf: (column: number) => number | undefined;
  keys: () => IterableIterator<string>;
  formatKeys: () => IterableIterator<string>;
  reset: (sheet: SheetContent, changed: Set<string>) => void;
  receive: (operation: LoggedOperation, changed: Set<string>) => Arrival;
  isAhead: () => boolean;
  operationAt: (version: number) => LoggedOperation | undefined;
  rememberStructureChanges: (changes: SavedStructureChange[]) => void;
  structureChangesAfter: (version: number) => SavedStructureChange[];
}

const REMEMBERED_OPERATIONS_MAX = 200;

export function createServerCopy(
  onStructureChange: (saved: SavedStructureChange) => void = () => {},
): ServerCopy {
  let version = 0;
  let rowCount = 0;
  let contents = new Map<string, string>();
  let formats = new Map<string, CellFormat>();
  let columnWidths: ColumnWidths = {};
  const waiting = new Map<number, LoggedOperation>();
  const received = new Map<number, LoggedOperation>();

  function remember(operation: LoggedOperation) {
    received.set(operation.version, operation);
    if (received.size <= REMEMBERED_OPERATIONS_MAX) return;
    const [oldest] = received.keys();
    if (oldest !== undefined) received.delete(oldest);
  }

  const structureChanges = new Map<number, SavedStructureChange['change']>();

  function setContents(cells: SheetChange['cells'], changed: Set<string>) {
    for (const { row, column, content } of cells) {
      const key = keyOf(row, column);
      if (content === '') contents.delete(key);
      else contents.set(key, content);
      changed.add(key);
    }
    rowCount = grownRowCount(
      rowCount,
      cells.map(({ row }) => row),
    );
  }

  function setFormats(cells: FormattedCell[]) {
    for (const { row, column, format } of cells) {
      const key = keyOf(row, column);
      if (format) formats.set(key, format);
      else formats.delete(key);
    }
    rowCount = grownRowCount(
      rowCount,
      cells.map(({ row }) => row),
    );
  }

  function shiftContents(change: StructureChange, changed: Set<string>) {
    const shifted = new Map<string, string>();
    for (const [key, content] of contents) {
      changed.add(key);
      const moved = positionAfter(change, addressOf(key));
      if (!moved) continue;
      const movedKey = keyOf(moved.row, moved.column);
      shifted.set(movedKey, followStructureChange(content, change));
      changed.add(movedKey);
    }
    contents = shifted;
    formats = shiftedFormats(change);
    columnWidths = widthsAfter(columnWidths, change);
    rowCount = rowCountAfter(change, rowCount);
  }

  function shiftedFormats(change: StructureChange) {
    const shifted = new Map<string, CellFormat>();
    for (const [key, format] of formats) {
      const moved = positionAfter(change, addressOf(key));
      if (moved) shifted.set(keyOf(moved.row, moved.column), format);
    }
    return shifted;
  }

  function apply({ version: operationVersion, change }: LoggedOperation, changed: Set<string>) {
    version = operationVersion;
    switch (change.type) {
      case 'SET_CONTENT':
        setContents(change.cells, changed);
        setFormats(change.formats ?? []);
        break;
      case 'SET_COLUMN_WIDTH':
        columnWidths = withColumnWidth(columnWidths, change.column, change.width);
        break;
      case 'RESTORE':
      case 'IMPORT':
        break;
      default:
        shiftContents(change, changed);
        structureChanges.set(operationVersion, change);
        onStructureChange({ version: operationVersion, change });
        if ('cells' in change && change.cells) setContents(change.cells, changed);
        if ('formats' in change && change.formats) setFormats(change.formats);
        if ('columnWidths' in change) columnWidths = { ...columnWidths, ...change.columnWidths };
    }
  }

  function applyWaiting(changed: Set<string>) {
    for (let next = waiting.get(version + 1); next; next = waiting.get(version + 1)) {
      if (next.change.type === 'RESTORE' || next.change.type === 'IMPORT') break;
      waiting.delete(next.version);
      apply(next, changed);
    }
    for (const waitingVersion of waiting.keys()) {
      if (waitingVersion <= version) waiting.delete(waitingVersion);
    }
  }

  return {
    get version() {
      return version;
    },
    get rowCount() {
      return rowCount;
    },
    contentAt: (key) => contents.get(key),
    formatAt: (key) => formats.get(key),
    widthOf: (column) => columnWidths[column],
    keys: () => contents.keys(),
    formatKeys: () => formats.keys(),
    reset(sheet, changed) {
      for (const key of contents.keys()) changed.add(key);
      contents = new Map(
        sheet.cells.map(({ row, column, content }) => [keyOf(row, column), content]),
      );
      for (const key of contents.keys()) changed.add(key);
      formats = new Map(
        sheet.formats.flatMap(({ row, column, format }) =>
          format ? [[keyOf(row, column), format]] : [],
        ),
      );
      columnWidths = sheet.columnWidths;
      version = sheet.version;
      rowCount = sheet.rowCount;
      applyWaiting(changed);
    },
    receive(operation, changed) {
      remember(operation);
      if (operation.version <= version) return 'old';
      waiting.set(operation.version, operation);
      applyWaiting(changed);
      return version < operation.version ? 'ahead' : 'applied';
    },
    isAhead: () => waiting.size > 0,
    operationAt: (operationVersion) => received.get(operationVersion),
    rememberStructureChanges(changes) {
      for (const { version: changeVersion, change } of changes) {
        structureChanges.set(changeVersion, change);
      }
    },
    structureChangesAfter: (after) =>
      [...structureChanges]
        .filter(([changeVersion]) => changeVersion > after && changeVersion <= version)
        .sort(([one], [other]) => one - other)
        .map(([changeVersion, change]) => ({ version: changeVersion, change })),
  };
}
