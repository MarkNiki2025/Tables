import type {
  LoggedOperation,
  SavedStructureChange,
  SheetChange,
  SheetContent,
  StructureChange,
} from '@gridly/shared/contracts';
import { grownRowCount, positionAfter, rowCountAfter } from '@gridly/shared/document';
import { followStructureChange } from '@gridly/shared/formula';
import { addressOf, keyOf } from '@/sheet/cell/address';

export type Arrival = 'applied' | 'old' | 'ahead';

export interface ServerCopy {
  readonly version: number;
  readonly rowCount: number;
  contentAt: (key: string) => string | undefined;
  keys: () => IterableIterator<string>;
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
    rowCount = rowCountAfter(change, rowCount);
  }

  function apply({ version: operationVersion, change }: LoggedOperation, changed: Set<string>) {
    version = operationVersion;
    if (change.type === 'SET_CONTENT') setContents(change.cells, changed);
    else if (change.type !== 'RESTORE') {
      shiftContents(change, changed);
      structureChanges.set(operationVersion, change);
      onStructureChange({ version: operationVersion, change });
      if ('cells' in change && change.cells) setContents(change.cells, changed);
    }
  }

  function applyWaiting(changed: Set<string>) {
    for (let next = waiting.get(version + 1); next; next = waiting.get(version + 1)) {
      if (next.change.type === 'RESTORE') break;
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
    keys: () => contents.keys(),
    reset(sheet, changed) {
      for (const key of contents.keys()) changed.add(key);
      contents = new Map(
        sheet.cells.map(({ row, column, content }) => [keyOf(row, column), content]),
      );
      for (const key of contents.keys()) changed.add(key);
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
