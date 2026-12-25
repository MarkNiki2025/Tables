import type { OperationResult } from '@gridly/shared/contracts';
import { keyOf } from './cellKey';

export interface QueuedEdit {
  operationId: string;
  openedAt: number;
  row: number;
  column: number;
  content: string;
  failures: number;
}

interface AnsweredEdit {
  content: string;
  version: number;
}

export interface Rejection {
  edit: QueuedEdit;
  changedBy: string;
}

export interface EditQueue {
  readonly size: number;
  add: (edit: Omit<QueuedEdit, 'operationId' | 'failures'>) => void;
  first: () => QueuedEdit | undefined;
  baseVersionOf: (edit: QueuedEdit) => number;
  settleFirst: (result: OperationResult) => Rejection | null;
  failFirst: () => number;
  dropFirst: () => void;
  drawnContentAt: (key: string) => string | undefined;
  answeredVersionAt: (key: string) => number;
  waitingOpenedAt: (key: string) => number | undefined;
  forgetAnsweredUpTo: (version: number, changed: Set<string>) => void;
  drawnKeys: () => Set<string>;
  waitingRows: () => number[];
}

export function createEditQueue(): EditQueue {
  let waiting: QueuedEdit[] = [];
  let latestWaiting = new Map<string, string>();
  let latestOpenedAt = new Map<string, number>();
  const answered = new Map<string, AnsweredEdit>();
  const ownAcceptedAt = new Map<string, number>();

  function rememberWaiting(edits: QueuedEdit[]) {
    waiting = edits;
    latestWaiting = new Map(
      waiting.map(({ row, column, content }) => [keyOf(row, column), content]),
    );
    latestOpenedAt = new Map(
      waiting.map(({ row, column, openedAt }) => [keyOf(row, column), openedAt]),
    );
  }

  return {
    get size() {
      return waiting.length;
    },
    add(edit) {
      rememberWaiting([...waiting, { ...edit, operationId: crypto.randomUUID(), failures: 0 }]);
    },
    first: () => waiting[0],
    baseVersionOf(edit) {
      const ownVersion = ownAcceptedAt.get(keyOf(edit.row, edit.column)) ?? 0;
      return Math.max(edit.openedAt, ownVersion);
    },
    settleFirst({ version, rejected }) {
      const [edit] = waiting;
      if (!edit) return null;
      rememberWaiting(waiting.slice(1));
      const key = keyOf(edit.row, edit.column);
      const lost = rejected.find(({ row, column }) => row === edit.row && column === edit.column);
      if (lost) {
        answered.set(key, { content: lost.content, version });
        return { edit, changedBy: lost.changedBy };
      }
      answered.set(key, { content: edit.content, version });
      ownAcceptedAt.set(key, Math.max(ownAcceptedAt.get(key) ?? 0, version));
      return null;
    },
    failFirst() {
      const [edit, ...rest] = waiting;
      if (!edit) return 0;
      const failed = { ...edit, failures: edit.failures + 1 };
      rememberWaiting([failed, ...rest]);
      return failed.failures;
    },
    dropFirst() {
      rememberWaiting(waiting.slice(1));
    },
    drawnContentAt: (key) => latestWaiting.get(key) ?? answered.get(key)?.content,
    answeredVersionAt: (key) => answered.get(key)?.version ?? 0,
    waitingOpenedAt: (key) => latestOpenedAt.get(key),
    forgetAnsweredUpTo(version, changed) {
      for (const [key, edit] of answered) {
        if (edit.version > version) continue;
        answered.delete(key);
        changed.add(key);
      }
    },
    drawnKeys: () => new Set([...latestWaiting.keys(), ...answered.keys()]),
    waitingRows: () => waiting.map(({ row }) => row),
  };
}
