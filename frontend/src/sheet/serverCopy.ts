import type { AcceptedOperation, SheetContent } from '@gridly/shared/contracts';
import { grownRowCount } from '@gridly/shared/document';
import { keyOf } from './cellKey';

export type Arrival = 'applied' | 'old' | 'ahead';

export interface ServerCopy {
  readonly version: number;
  readonly rowCount: number;
  contentAt: (key: string) => string | undefined;
  keys: () => IterableIterator<string>;
  reset: (sheet: SheetContent, changed: Set<string>) => void;
  receive: (operation: AcceptedOperation, changed: Set<string>) => Arrival;
  isAhead: () => boolean;
}

export function createServerCopy(): ServerCopy {
  let version = 0;
  let rowCount = 0;
  let contents = new Map<string, string>();
  const waiting = new Map<number, AcceptedOperation>();

  function apply(operation: AcceptedOperation, changed: Set<string>) {
    for (const { row, column, content } of operation.change.cells) {
      const key = keyOf(row, column);
      if (content === '') contents.delete(key);
      else contents.set(key, content);
      changed.add(key);
    }
    rowCount = grownRowCount(
      rowCount,
      operation.change.cells.map(({ row }) => row),
    );
    version = operation.version;
  }

  function applyWaiting(changed: Set<string>) {
    for (let next = waiting.get(version + 1); next; next = waiting.get(version + 1)) {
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
      if (operation.version <= version) return 'old';
      waiting.set(operation.version, operation);
      if (operation.version > version + 1) return 'ahead';
      applyWaiting(changed);
      return 'applied';
    },
    isAhead: () => waiting.size > 0,
  };
}
