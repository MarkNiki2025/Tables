import type {
  OperationResult,
  SavedStructureChange,
  SheetRequest,
  StructureChange,
  StructureRefusal,
} from '@gridly/shared/contracts';
import type { Action } from './undoHistory';
import { carryCell, carryStructureChange, positionAfter } from '@gridly/shared/document';
import { followStructureChange } from '@gridly/shared/formula';
import { addressOf, keyOf } from '@/sheet/cell/address';

export interface EditedCell {
  row: number;
  column: number;
  content: string;
  openedAt: number;
}

export interface QueuedEdit {
  operationId: string;
  addressedAt: number;
  sent: EditedCell[];
  drawn: (EditedCell | null)[];
  allOrNothing: boolean;
  structure: { change: StructureChange; baseVersion: number } | null;
  restore?: number;
  undo?: Action;
  failures: number;
}

interface AnsweredEdit {
  content: string;
  version: number;
  isShiftedAlready: boolean;
}

export interface LostCell {
  row: number;
  column: number;
  yourContent: string;
  changedBy: string;
  deleted: boolean;
  restored?: boolean;
}

export interface Readdressed {
  lost: LostCell[];
  refusal: StructureRefusal | null;
}

export interface EditQueue {
  readonly size: number;
  add: (
    cells: EditedCell[],
    allOrNothing: boolean,
    addressedAt: number,
    operationId?: string,
  ) => string;
  addStructure: (
    change: StructureChange,
    baseVersion: number,
    addressedAt: number,
    operationId?: string,
  ) => string;
  addRestore: (version: number, addressedAt: number) => string;
  addUndo: (target: Action, addressedAt: number, operationId: string) => void;
  acceptOwn: (cells: { row: number; column: number }[], version: number) => void;
  first: () => QueuedEdit | undefined;
  isWaiting: (operationId: string) => boolean;
  requestOf: (edit: QueuedEdit) => SheetRequest;
  settleFirst: (result: OperationResult) => LostCell[];
  failFirst: () => number;
  dropFirst: () => void;
  readdressFirst: (addressedAt: number) => Readdressed;
  shift: (change: SavedStructureChange['change']) => void;
  redraw: () => void;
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

export function drawnCellsOf({ drawn }: QueuedEdit): EditedCell[] {
  return drawn.filter((cell) => cell !== null);
}

function shiftedKeys<Value>(
  entries: Map<string, Value>,
  change: StructureChange,
  shiftValue: (value: Value) => Value = (value) => value,
): Map<string, Value> {
  const shifted = new Map<string, Value>();
  for (const [key, value] of entries) {
    const moved = positionAfter(change, addressOf(key));
    if (moved) shifted.set(keyOf(moved.row, moved.column), shiftValue(value));
  }
  return shifted;
}

export function createEditQueue(
  structureChangesAfter: (version: number) => SavedStructureChange[] = () => [],
): EditQueue {
  let waiting: QueuedEdit[] = [];
  let latestWaiting = new Map<string, EditedCell>();
  let answered = new Map<string, AnsweredEdit>();
  let ownAcceptedAt = new Map<string, number>();
  const frozen = new Map<string, SheetRequest>();

  function rememberWaiting(edits: QueuedEdit[]) {
    waiting = edits;
    latestWaiting = new Map();
    for (const edit of waiting) {
      for (const cell of drawnCellsOf(edit)) {
        latestWaiting.set(keyOf(cell.row, cell.column), cell);
      }
    }
  }

  function drawnFor(sent: EditedCell[], addressedAt: number): (EditedCell | null)[] {
    const later = structureChangesAfter(addressedAt);
    if (later.length === 0) return sent;
    return sent.map((cell) => {
      const carried = carryCell(cell, later);
      return 'cell' in carried ? carried.cell : null;
    });
  }

  function baseVersionOf(sent: EditedCell, drawn: EditedCell | null) {
    if (!drawn) return sent.openedAt;
    return Math.max(sent.openedAt, ownAcceptedAt.get(keyOf(drawn.row, drawn.column)) ?? 0);
  }

  function freeze(edit: QueuedEdit): SheetRequest {
    if (edit.undo) {
      return {
        operationId: edit.operationId,
        ...(edit.undo.allOrNothing && { allOrNothing: true }),
        change: { type: 'UNDO', version: edit.undo.version ?? 0 },
      };
    }
    if (edit.restore !== undefined) {
      return {
        operationId: edit.operationId,
        change: { type: 'RESTORE', version: edit.restore },
      };
    }
    if (edit.structure) {
      const { change, baseVersion } = edit.structure;
      return { operationId: edit.operationId, baseVersion, addressedAt: edit.addressedAt, change };
    }
    const bases = edit.sent.map((cell, index) => baseVersionOf(cell, edit.drawn[index] ?? null));
    const baseVersion = mostCommon(bases);
    return {
      operationId: edit.operationId,
      baseVersion,
      addressedAt: edit.addressedAt,
      ...(edit.allOrNothing && { allOrNothing: true }),
      change: {
        type: 'SET_CONTENT',
        cells: edit.sent.map(({ row, column, content }, index) => {
          const cellBase = bases[index] ?? baseVersion;
          return cellBase === baseVersion
            ? { row, column, content }
            : { row, column, content, baseVersion: cellBase };
        }),
      },
    };
  }

  function forget(edit: QueuedEdit) {
    frozen.delete(edit.operationId);
  }

  return {
    get size() {
      return waiting.length;
    },
    add(cells, allOrNothing, addressedAt, operationId = crypto.randomUUID()) {
      rememberWaiting([
        ...waiting,
        {
          operationId,
          addressedAt,
          sent: cells,
          drawn: cells,
          allOrNothing,
          structure: null,
          failures: 0,
        },
      ]);
      return operationId;
    },
    addStructure(change, baseVersion, addressedAt, operationId = crypto.randomUUID()) {
      rememberWaiting([
        ...waiting,
        {
          operationId,
          addressedAt,
          sent: [],
          drawn: [],
          allOrNothing: true,
          structure: { change, baseVersion },
          failures: 0,
        },
      ]);
      return operationId;
    },
    addRestore(version, addressedAt) {
      const operationId = crypto.randomUUID();
      rememberWaiting([
        ...waiting,
        {
          operationId,
          addressedAt,
          sent: [],
          drawn: [],
          allOrNothing: true,
          structure: null,
          restore: version,
          failures: 0,
        },
      ]);
      return operationId;
    },
    addUndo(target, addressedAt, operationId) {
      rememberWaiting([
        ...waiting,
        {
          operationId,
          addressedAt,
          sent: [],
          drawn: [],
          allOrNothing: target.allOrNothing,
          structure: null,
          undo: target,
          failures: 0,
        },
      ]);
    },
    acceptOwn(cells, version) {
      for (const { row, column } of cells) {
        const key = keyOf(row, column);
        ownAcceptedAt.set(key, Math.max(ownAcceptedAt.get(key) ?? 0, version));
      }
    },
    first: () => waiting[0],
    isWaiting: (operationId) => waiting.some((edit) => edit.operationId === operationId),
    requestOf(edit) {
      const known = frozen.get(edit.operationId);
      if (known) return known;
      const request = freeze(edit);
      frozen.set(edit.operationId, request);
      return request;
    },
    settleFirst({ version, rejected }) {
      const [edit] = waiting;
      if (!edit) return [];
      forget(edit);
      rememberWaiting(waiting.slice(1));
      const winners = new Map(rejected.map((cell) => [keyOf(cell.row, cell.column), cell]));
      const lost: LostCell[] = [];
      edit.sent.forEach((sent, index) => {
        const drawn = edit.drawn[index] ?? null;
        const winner = winners.get(keyOf(sent.row, sent.column));
        if (winner) {
          const deleted = winner.reason !== undefined || !drawn;
          const shown = drawn ?? sent;
          if (!deleted)
            answered.set(keyOf(shown.row, shown.column), {
              content: winner.content,
              version,
              isShiftedAlready: true,
            });
          lost.push({
            row: shown.row,
            column: shown.column,
            yourContent: shown.content,
            changedBy: winner.changedBy,
            deleted,
            ...(winner.reason === 'RESTORED' && { restored: true }),
          });
          return;
        }
        if ((rejected.length > 0 && edit.allOrNothing) || !drawn) return;
        const key = keyOf(drawn.row, drawn.column);
        answered.set(key, { content: drawn.content, version, isShiftedAlready: false });
        ownAcceptedAt.set(key, Math.max(ownAcceptedAt.get(key) ?? 0, version));
      });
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
      const [edit] = waiting;
      if (edit) forget(edit);
      rememberWaiting(waiting.slice(1));
    },
    readdressFirst(addressedAt) {
      const [edit, ...rest] = waiting;
      const nothingLost: Readdressed = { lost: [], refusal: null };
      if (!edit) return nothingLost;
      forget(edit);
      if (edit.restore !== undefined || edit.undo) return nothingLost;
      if (edit.structure) {
        const carried = carryStructureChange(
          edit.structure.change,
          structureChangesAfter(edit.addressedAt),
        );
        if (carried === 'ALREADY_DELETED' || carried === 'CHANGED_INSIDE') {
          rememberWaiting(rest);
          if (carried === 'ALREADY_DELETED') return nothingLost;
          return { lost: [], refusal: { code: 'CHANGED_MEANWHILE', changedBy: [] } };
        }
        const structure = { ...edit.structure, change: carried };
        rememberWaiting([{ ...edit, addressedAt, structure }, ...rest]);
        return nothingLost;
      }
      const later = structureChangesAfter(edit.addressedAt);
      const carried = edit.sent.map((cell) => carryCell(cell, later));
      const lost = edit.sent.flatMap((sent, index): LostCell[] => {
        const result = carried[index];
        if (!result || 'cell' in result) return [];
        return [
          {
            row: sent.row,
            column: sent.column,
            yourContent: sent.content,
            changedBy: '',
            deleted: true,
            ...(result.reason === 'RESTORED' && { restored: true }),
          },
        ];
      });
      const kept = carried.flatMap((result) => ('cell' in result ? [result.cell] : []));
      const isRefusedWhole = edit.allOrNothing && lost.length > 0;
      if (isRefusedWhole || kept.length === 0) rememberWaiting(rest);
      else rememberWaiting([{ ...edit, addressedAt, sent: kept, drawn: kept }, ...rest]);
      return { lost, refusal: null };
    },
    shift(change) {
      if (change.type === 'RESTORE') {
        answered = new Map();
        ownAcceptedAt = new Map();
        return;
      }
      answered = shiftedKeys(answered, change, (edit) =>
        edit.isShiftedAlready
          ? edit
          : { ...edit, content: followStructureChange(edit.content, change) },
      );
      ownAcceptedAt = shiftedKeys(ownAcceptedAt, change);
    },
    redraw() {
      rememberWaiting(
        waiting.map((edit) => ({ ...edit, drawn: drawnFor(edit.sent, edit.addressedAt) })),
      );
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
    waitingRows: () => waiting.flatMap((edit) => drawnCellsOf(edit).map(({ row }) => row)),
  };
}
