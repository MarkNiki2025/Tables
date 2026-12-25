import type { OperationRequest, OperationResult } from '@gridly/shared/contracts';
import { keyOf } from './cellKey';

export interface EditedCell {
  row: number;
  column: number;
  content: string;
  openedAt: number;
}

export interface QueuedEdit {
  operationId: string;
  cells: EditedCell[];
  allOrNothing: boolean;
  failures: number;
}

interface AnsweredEdit {
  content: string;
  version: number;
}

export interface LostCell {
  row: number;
  column: number;
  yourContent: string;
  changedBy: string;
}

export interface EditQueue {
  readonly size: number;
  add: (cells: EditedCell[], allOrNothing: boolean, operationId?: string) => void;
  first: () => QueuedEdit | undefined;
  isWaiting: (operationId: string) => boolean;
  requestOf: (edit: QueuedEdit) => OperationRequest;
  settleFirst: (result: OperationResult) => LostCell[];
  failFirst: () => number;
  dropFirst: () => void;
  drawnContentAt: (key: string) => string | undefined;
  answeredVersionAt: (key: string) => number;
  waitingOpenedAt: (key: string) => number | undefined;
  forgetAnsweredUpTo: (version: number, changed: Set<string>) => void;
  drawnKeys: () => Set<string>;
  waitingRows: () => number[];
}

function mostCommon(values: number[]): number {
  const counts = new Map<number, number>();
  let best = values[0] ?? 0;
  for (const value of values) {
    const count = (counts.get(value) ?? 0) + 1;
    counts.set(value, count);
    if (count > (counts.get(best) ?? 0)) best = value;
  }
  return best;
}

export function createEditQueue(): EditQueue {
  let waiting: QueuedEdit[] = [];
  let latestWaiting = new Map<string, EditedCell>();
  const answered = new Map<string, AnsweredEdit>();
  const ownAcceptedAt = new Map<string, number>();

  function rememberWaiting(edits: QueuedEdit[]) {
    waiting = edits;
    latestWaiting = new Map();
    for (const edit of waiting) {
      for (const cell of edit.cells) latestWaiting.set(keyOf(cell.row, cell.column), cell);
    }
  }

  function baseVersionOf(cell: EditedCell) {
    return Math.max(cell.openedAt, ownAcceptedAt.get(keyOf(cell.row, cell.column)) ?? 0);
  }

  return {
    get size() {
      return waiting.length;
    },
    add(cells, allOrNothing, operationId = crypto.randomUUID()) {
      rememberWaiting([...waiting, { operationId, cells, allOrNothing, failures: 0 }]);
    },
    first: () => waiting[0],
    isWaiting: (operationId) => waiting.some((edit) => edit.operationId === operationId),
    requestOf(edit) {
      const bases = edit.cells.map(baseVersionOf);
      const baseVersion = mostCommon(bases);
      return {
        operationId: edit.operationId,
        baseVersion,
        ...(edit.allOrNothing && { allOrNothing: true }),
        change: {
          type: 'SET_CONTENT',
          cells: edit.cells.map(({ row, column, content }, index) => {
            const cellBase = bases[index] ?? baseVersion;
            return cellBase === baseVersion
              ? { row, column, content }
              : { row, column, content, baseVersion: cellBase };
          }),
        },
      };
    },
    settleFirst({ version, rejected }) {
      const [edit] = waiting;
      if (!edit) return [];
      rememberWaiting(waiting.slice(1));
      const winners = new Map(rejected.map((cell) => [keyOf(cell.row, cell.column), cell]));
      const lost: LostCell[] = [];
      for (const { row, column, content } of edit.cells) {
        const key = keyOf(row, column);
        const winner = winners.get(key);
        if (winner) {
          answered.set(key, { content: winner.content, version });
          lost.push({ row, column, yourContent: content, changedBy: winner.changedBy });
          continue;
        }
        if (rejected.length > 0 && edit.allOrNothing) continue;
        answered.set(key, { content, version });
        ownAcceptedAt.set(key, Math.max(ownAcceptedAt.get(key) ?? 0, version));
      }
      return lost;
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
    drawnContentAt: (key) => latestWaiting.get(key)?.content ?? answered.get(key)?.content,
    answeredVersionAt: (key) => answered.get(key)?.version ?? 0,
    waitingOpenedAt: (key) => latestWaiting.get(key)?.openedAt,
    forgetAnsweredUpTo(version, changed) {
      for (const [key, edit] of answered) {
        if (edit.version > version) continue;
        answered.delete(key);
        changed.add(key);
      }
    },
    drawnKeys: () => new Set([...latestWaiting.keys(), ...answered.keys()]),
    waitingRows: () => waiting.flatMap(({ cells }) => cells.map(({ row }) => row)),
  };
}
