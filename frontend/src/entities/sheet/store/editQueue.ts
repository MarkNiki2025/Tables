import type {
  CellFormat,
  ColumnWidthChange,
  OperationResult,
  SavedStructureChange,
  SheetRequest,
  StructureChange,
  StructureRefusal,
} from '@gridly/shared/contracts';
import type { Action } from './undoHistory';
import {
  carryCell,
  carryPosition,
  carryStructureChange,
  positionAfter,
  widthsAfter,
} from '@gridly/shared/document';
import { followStructureChange } from '@gridly/shared/formula';
import { addressOf, keyOf } from '@entities/sheet/cell/address';

export interface EditedCell {
  row: number;
  column: number;
  content: string;
  openedAt: number;
}

export interface EditedFormat {
  row: number;
  column: number;
  format: CellFormat | null;
  openedAt: number;
}

export interface QueuedEdit {
  operationId: string;
  addressedAt: number;
  sent: EditedCell[];
  drawn: (EditedCell | null)[];
  sentFormats: EditedFormat[];
  drawnFormats: (EditedFormat | null)[];
  width?: ColumnWidthChange;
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

interface AnsweredFormat {
  format: CellFormat | null;
  version: number;
}

interface AnsweredWidth {
  width: number | null;
  version: number;
}

export interface NewEdit {
  cells: EditedCell[];
  formats?: EditedFormat[];
  allOrNothing: boolean;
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
  add: (edit: NewEdit, addressedAt: number, operationId?: string) => string;
  addWidth: (column: number, width: number | null, addressedAt: number) => string;
  addStructure: (
    change: StructureChange,
    baseVersion: number,
    addressedAt: number,
    operationId?: string,
  ) => string;
  addRestore: (version: number, addressedAt: number) => string;
  addUndo: (target: Action, addressedAt: number, operationId: string) => void;
  acceptOwn: (cells: { row: number; column: number }[], version: number) => void;
  acceptOwnFormats: (cells: { row: number; column: number }[], version: number) => void;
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
  drawnFormatAt: (key: string) => CellFormat | null | undefined;
  drawnWidthOf: (column: number) => number | null | undefined;
  answeredVersionAt: (key: string) => number;
  answeredFormatVersionAt: (key: string) => number;
  waitingOpenedAt: (key: string) => number | undefined;
  waitingFormatOpenedAt: (key: string) => number | undefined;
  forgetAnsweredUpTo: (version: number, changed: Set<string>) => void;
  drawnKeys: () => Set<string>;
  drawnFormatKeys: () => Set<string>;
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

export function drawnFormatsOf({ drawnFormats }: QueuedEdit): EditedFormat[] {
  return drawnFormats.filter((cell) => cell !== null);
}

const NOTHING_SENT = { sent: [], drawn: [], sentFormats: [], drawnFormats: [], failures: 0 };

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
  let latestFormats = new Map<string, EditedFormat>();
  let answeredFormats = new Map<string, AnsweredFormat>();
  let ownFormatAcceptedAt = new Map<string, number>();
  let latestWidths = new Map<number, number | null>();
  let answeredWidths = new Map<number, AnsweredWidth>();
  const frozen = new Map<string, SheetRequest>();

  function rememberWaiting(edits: QueuedEdit[]) {
    waiting = edits;
    latestWaiting = new Map();
    latestFormats = new Map();
    latestWidths = new Map();
    for (const edit of waiting) {
      for (const cell of drawnCellsOf(edit)) {
        latestWaiting.set(keyOf(cell.row, cell.column), cell);
      }
      for (const cell of drawnFormatsOf(edit)) {
        latestFormats.set(keyOf(cell.row, cell.column), cell);
      }
      if (edit.width) latestWidths.set(edit.width.column, edit.width.width);
    }
  }

  function append(edit: QueuedEdit) {
    rememberWaiting([...waiting, edit]);
    return edit.operationId;
  }

  function drawnFormatsFor(sent: EditedFormat[], addressedAt: number): (EditedFormat | null)[] {
    const later = structureChangesAfter(addressedAt);
    if (later.length === 0) return sent;
    return sent.map((cell) => {
      const carried = carryPosition(cell, later);
      return 'cell' in carried ? carried.cell : null;
    });
  }

  function drawnFor(sent: EditedCell[], addressedAt: number): (EditedCell | null)[] {
    const later = structureChangesAfter(addressedAt);
    if (later.length === 0) return sent;
    return sent.map((cell) => {
      const carried = carryCell(cell, later);
      return 'cell' in carried ? carried.cell : null;
    });
  }

  function baseVersionOf(
    sent: { openedAt: number },
    drawn: { row: number; column: number } | null,
    accepted: Map<string, number>,
  ) {
    if (!drawn) return sent.openedAt;
    return Math.max(sent.openedAt, accepted.get(keyOf(drawn.row, drawn.column)) ?? 0);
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
    if (edit.width) {
      return {
        operationId: edit.operationId,
        addressedAt: edit.addressedAt,
        change: edit.width,
      };
    }
    const bases = edit.sent.map((cell, index) =>
      baseVersionOf(cell, edit.drawn[index] ?? null, ownAcceptedAt),
    );
    const formatBases = edit.sentFormats.map((cell, index) =>
      baseVersionOf(cell, edit.drawnFormats[index] ?? null, ownFormatAcceptedAt),
    );
    const baseVersion = mostCommon([...bases, ...formatBases]);
    const basedOn = (base = baseVersion) => (base === baseVersion ? {} : { baseVersion: base });
    return {
      operationId: edit.operationId,
      baseVersion,
      addressedAt: edit.addressedAt,
      ...(edit.allOrNothing && { allOrNothing: true }),
      change: {
        type: 'SET_CONTENT',
        cells: edit.sent.map(({ row, column, content }, index) => ({
          row,
          column,
          content,
          ...basedOn(bases[index]),
        })),
        ...(edit.sentFormats.length > 0 && {
          formats: edit.sentFormats.map(({ row, column, format }, index) => ({
            row,
            column,
            format,
            ...basedOn(formatBases[index]),
          })),
        }),
      },
    };
  }

  function shiftedWidths(change: StructureChange) {
    const moved = new Map<number, AnsweredWidth>();
    for (const [column, answeredWidth] of answeredWidths) {
      const [position] = Object.keys(widthsAfter({ [column]: 0 }, change));
      if (position !== undefined) moved.set(Number(position), answeredWidth);
    }
    return moved;
  }

  function forget(edit: QueuedEdit) {
    frozen.delete(edit.operationId);
  }

  return {
    get size() {
      return waiting.length;
    },
    add({ cells, formats = [], allOrNothing }, addressedAt, operationId = crypto.randomUUID()) {
      return append({
        ...NOTHING_SENT,
        operationId,
        addressedAt,
        sent: cells,
        drawn: cells,
        sentFormats: formats,
        drawnFormats: formats,
        allOrNothing,
        structure: null,
      });
    },
    addWidth(column, width, addressedAt) {
      return append({
        ...NOTHING_SENT,
        operationId: crypto.randomUUID(),
        addressedAt,
        allOrNothing: true,
        structure: null,
        width: { type: 'SET_COLUMN_WIDTH', column, width },
      });
    },
    addStructure(change, baseVersion, addressedAt, operationId = crypto.randomUUID()) {
      return append({
        ...NOTHING_SENT,
        operationId,
        addressedAt,
        allOrNothing: true,
        structure: { change, baseVersion },
      });
    },
    addRestore(version, addressedAt) {
      return append({
        ...NOTHING_SENT,
        operationId: crypto.randomUUID(),
        addressedAt,
        allOrNothing: true,
        structure: null,
        restore: version,
      });
    },
    addUndo(target, addressedAt, operationId) {
      append({
        ...NOTHING_SENT,
        operationId,
        addressedAt,
        allOrNothing: target.allOrNothing,
        structure: null,
        undo: target,
      });
    },
    acceptOwn(cells, version) {
      for (const { row, column } of cells) {
        const key = keyOf(row, column);
        ownAcceptedAt.set(key, Math.max(ownAcceptedAt.get(key) ?? 0, version));
      }
    },
    acceptOwnFormats(cells, version) {
      for (const { row, column } of cells) {
        const key = keyOf(row, column);
        ownFormatAcceptedAt.set(key, Math.max(ownFormatAcceptedAt.get(key) ?? 0, version));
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
    settleFirst({ version, rejected, rejectedFormats = [] }) {
      const [edit] = waiting;
      if (!edit) return [];
      forget(edit);
      rememberWaiting(waiting.slice(1));
      const winners = new Map(rejected.map((cell) => [keyOf(cell.row, cell.column), cell]));
      const lost: LostCell[] = [];
      const isRefusedWhole = edit.allOrNothing && rejected.length + rejectedFormats.length > 0;
      const formatWinners = new Map(
        rejectedFormats.map((cell) => [keyOf(cell.row, cell.column), cell]),
      );
      if (edit.width && version > edit.addressedAt) {
        answeredWidths.set(edit.width.column, { width: edit.width.width, version });
      }
      edit.sentFormats.forEach((sent, index) => {
        const drawn = edit.drawnFormats[index];
        if (!drawn) return;
        const key = keyOf(drawn.row, drawn.column);
        const winner = formatWinners.get(keyOf(sent.row, sent.column));
        if (winner) {
          if (winner.reason === undefined) {
            answeredFormats.set(key, { format: winner.format, version });
          }
          return;
        }
        if (isRefusedWhole) return;
        answeredFormats.set(key, { format: drawn.format, version });
        ownFormatAcceptedAt.set(key, Math.max(ownFormatAcceptedAt.get(key) ?? 0, version));
      });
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
        if (isRefusedWhole || !drawn) return;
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
      if (edit.width) {
        const position = { row: 0, column: edit.width.column };
        const later = structureChangesAfter(edit.addressedAt).filter(
          ({ change }) => change.type !== 'INSERT_ROWS' && change.type !== 'DELETE_ROWS',
        );
        const carried = carryPosition(position, later);
        if (!('cell' in carried)) {
          rememberWaiting(rest);
          return nothingLost;
        }
        const width = { ...edit.width, column: carried.cell.column };
        rememberWaiting([{ ...edit, addressedAt, width }, ...rest]);
        return nothingLost;
      }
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
      const keptFormats = edit.sentFormats.flatMap((cell) => {
        const result = carryPosition(cell, later);
        return 'cell' in result ? [result.cell] : [];
      });
      const lostAny = lost.length > 0 || keptFormats.length < edit.sentFormats.length;
      const isRefusedWhole = edit.allOrNothing && lostAny;
      if (isRefusedWhole || kept.length + keptFormats.length === 0) rememberWaiting(rest);
      else {
        const readdressed = {
          ...edit,
          addressedAt,
          sent: kept,
          drawn: kept,
          sentFormats: keptFormats,
          drawnFormats: keptFormats,
        };
        rememberWaiting([readdressed, ...rest]);
      }
      return { lost, refusal: null };
    },
    shift(change) {
      if (change.type === 'RESTORE') {
        answered = new Map();
        ownAcceptedAt = new Map();
        answeredFormats = new Map();
        ownFormatAcceptedAt = new Map();
        answeredWidths = new Map();
        return;
      }
      answered = shiftedKeys(answered, change, (edit) =>
        edit.isShiftedAlready
          ? edit
          : { ...edit, content: followStructureChange(edit.content, change) },
      );
      ownAcceptedAt = shiftedKeys(ownAcceptedAt, change);
      answeredFormats = shiftedKeys(answeredFormats, change);
      ownFormatAcceptedAt = shiftedKeys(ownFormatAcceptedAt, change);
      answeredWidths = shiftedWidths(change);
    },
    redraw() {
      rememberWaiting(
        waiting.map((edit) => ({
          ...edit,
          drawn: drawnFor(edit.sent, edit.addressedAt),
          drawnFormats: drawnFormatsFor(edit.sentFormats, edit.addressedAt),
        })),
      );
    },
    drawnContentAt: (key) => latestWaiting.get(key)?.content ?? answered.get(key)?.content,
    drawnFormatAt(key) {
      const drawn = latestFormats.get(key) ?? answeredFormats.get(key);
      return drawn?.format;
    },
    drawnWidthOf(column) {
      const latest = latestWidths.get(column);
      return latest === undefined ? answeredWidths.get(column)?.width : latest;
    },
    answeredVersionAt: (key) => answered.get(key)?.version ?? 0,
    answeredFormatVersionAt: (key) => answeredFormats.get(key)?.version ?? 0,
    waitingOpenedAt: (key) => latestWaiting.get(key)?.openedAt,
    waitingFormatOpenedAt: (key) => latestFormats.get(key)?.openedAt,
    forgetAnsweredUpTo(version, changed) {
      for (const [key, edit] of answered) {
        if (edit.version > version) continue;
        answered.delete(key);
        changed.add(key);
      }
      for (const [key, edit] of answeredFormats) {
        if (edit.version <= version) answeredFormats.delete(key);
      }
      for (const [column, edit] of answeredWidths) {
        if (edit.version <= version) answeredWidths.delete(column);
      }
    },
    drawnKeys: () => new Set([...latestWaiting.keys(), ...answered.keys()]),
    drawnFormatKeys: () => new Set([...latestFormats.keys(), ...answeredFormats.keys()]),
    waitingRows: () =>
      waiting.flatMap((edit) =>
        [...drawnCellsOf(edit), ...drawnFormatsOf(edit)].map(({ row }) => row),
      ),
  };
}
