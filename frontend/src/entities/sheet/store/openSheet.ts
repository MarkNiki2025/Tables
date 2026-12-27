import type {
  CellFormat,
  LoggedOperation,
  MissedOperations,
  OperationResult,
  Selection,
  SheetContent,
  SheetRequest,
  SheetRole,
  SavedStructureChange,
  StructureChange,
  StructureRefusal,
} from '@gridly/shared/contracts';
import type { CellValue } from '@gridly/shared/calc';
import {
  CHANGED_CELLS_MAX,
  grownRowCount,
  isInsert,
  linesAfter,
  positionAfter,
  type Lines,
} from '@gridly/shared/document';
import { errorCodeOf } from '@entities/http';
import { addressOf, keyOf } from '@entities/sheet/cell/address';
import { createCellValues } from '@entities/sheet/calc/cellValues';
import type { Calculation } from '@entities/sheet/calc/calculation';
import {
  createEditQueue,
  drawnCellsOf,
  type EditedCell,
  type EditedFormat,
  type LostCell,
  type QueuedEdit,
} from './editQueue';
import type { LiveConnection } from '@entities/sheet/connection/liveConnection';
import { createPresence, type Presence } from '@entities/sheet/connection/presence';
import { createServerCopy } from './serverCopy';
import { createUndoHistory, type Action, type Direction } from './undoHistory';

type FailureCode = ReturnType<typeof errorCodeOf>;

export interface SheetHeader {
  id: string;
  name: string;
  role: SheetRole;
  rowCount: number;
}

export interface SheetView {
  header: SheetHeader | null;
  loadError: FailureCode | null;
  pending: number;
  offline: boolean;
  liveDown: boolean;
  deleted: boolean;
  error: FailureCode | null;
  calculationStopped: boolean;
  canUndo: boolean;
  canRedo: boolean;
}

export interface Conflict {
  cells: {
    row: number;
    column: number;
    yourContent: string;
    refusedAt: number;
    deleted: boolean;
    restored?: boolean;
  }[];
  changedBy: string[];
  moved: boolean;
  operationId: string;
}

export interface CellEdit {
  row: number;
  column: number;
  content: string;
  openedAt?: number;
}

export interface FormatEdit {
  row: number;
  column: number;
  format: CellFormat | null;
}

export interface FormatsRefused {
  count: number;
  changedBy: string[];
}

export type EditRefusal = 'TOO_MANY_CELLS' | 'REQUEST_TOO_LARGE';

export interface StructureRetry {
  change: StructureChange;
  version: number;
}

export interface StructureRefused {
  refusal: StructureRefusal;
  change: StructureChange;
  retry: StructureRetry | null;
}

export interface UndoOutcome {
  direction: Direction;
  skipped: { changedBy: string }[];
  refusal?: StructureRefusal;
}

export interface StructureSeen {
  baseVersion: number;
  addressedAt: number;
}

export interface OpenSheetDependencies {
  load: () => Promise<SheetContent>;
  send: (operation: SheetRequest) => Promise<OperationResult>;
  fetchMissed: (after: number) => Promise<MissedOperations>;
  live: LiveConnection;
  onConflict: (conflict: Conflict) => void;
  onStructureRefused: (refused: StructureRefused) => void;
  onUndoIncomplete?: (outcome: UndoOutcome) => void;
  onEditsForbidden?: (cells: EditedCell[]) => void;
  onFormatsRefused?: (refused: FormatsRefused) => void;
  calculation: Calculation;
  retryDelayMs: number;
}

export interface OpenSheet {
  subscribe: (listener: () => void) => () => void;
  getView: () => SheetView;
  presence: Presence;
  getVersion: () => number;
  versionSeenAt: (row: number, column: number) => number;
  getCell: (row: number, column: number) => string;
  getValue: (row: number, column: number) => CellValue | undefined;
  getFormat: (row: number, column: number) => CellFormat | null;
  getColumnWidth: (column: number) => number | undefined;
  formatCells: (formats: FormatEdit[]) => EditRefusal | null;
  setColumnWidth: (column: number, width: number | null) => void;
  start: () => Promise<void>;
  edit: (row: number, column: number, content: string, openedAt?: number) => void;
  editCells: (
    cells: CellEdit[],
    allOrNothing?: boolean,
    operationId?: string,
    formats?: FormatEdit[],
  ) => EditRefusal | null;
  contentKeys: () => Iterable<string>;
  formatKeys: () => Iterable<string>;
  restore: (conflict: Conflict) => EditRefusal | null;
  changeStructure: (change: StructureChange, seen?: StructureSeen) => boolean;
  restoreVersion: (version: number) => boolean;
  undo: () => void;
  redo: () => void;
  onStructureChange: (listener: (saved: SavedStructureChange) => void) => () => void;
  editedSince: (row: number, column: number, ownEdit: number) => boolean;
  isWaiting: (operationId: string) => boolean;
  select: (selection: Selection | null) => void;
  dispose: () => void;
}

type CellPosition = Selection['from'];

function samePosition(left: CellPosition, right: CellPosition): boolean {
  return left.row === right.row && left.column === right.column;
}

function sameSelection(left: Selection | null, right: Selection | null): boolean {
  if (left === null || right === null) return left === right;
  return samePosition(left.from, right.from) && samePosition(left.to, right.to);
}

export const INTERNAL_ERROR_RETRIES = 5;
export const REQUEST_BYTES_MAX = 900_000;
const FORMATTED_REQUEST_BYTES_MAX = 1_900_000;
const LONGEST_CATCH_UP_BACKOFF = 4;

type SheetMeta = Omit<SheetHeader, 'rowCount'>;

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function acceptedPart(edit: QueuedEdit, result: OperationResult) {
  const { rejected, rejectedFormats = [] } = result;
  if (edit.allOrNothing && rejected.length + rejectedFormats.length > 0) {
    return { cells: [], formats: [] };
  }
  const acceptedOf = <Cell extends { row: number; column: number }>(
    sent: Cell[],
    drawn: (Cell | null)[],
    refused: { row: number; column: number }[],
  ) => {
    const lost = new Set(keysOf(refused));
    return sent.flatMap((cell, index) => {
      const shown = drawn[index];
      return !shown || lost.has(keyOf(cell.row, cell.column)) ? [] : [shown];
    });
  };
  return {
    cells: acceptedOf(edit.sent, edit.drawn, rejected).map(({ row, column, content }) => ({
      row,
      column,
      content,
    })),
    formats: acceptedOf(edit.sentFormats, edit.drawnFormats, rejectedFormats).map(
      ({ row, column, format }) => ({ row, column, format }),
    ),
  };
}

function conflictOf(
  lost: LostCell[],
  { allOrNothing, operationId }: QueuedEdit,
  refusedAt: number,
): Conflict {
  return {
    moved: allOrNothing,
    operationId,
    cells: lost.map(({ row, column, yourContent, deleted, restored }) => ({
      row,
      column,
      yourContent,
      refusedAt,
      deleted,
      ...(restored && { restored }),
    })),
    changedBy: [...new Set(lost.flatMap(({ changedBy }) => (changedBy ? [changedBy] : [])))],
  };
}

function keysOf(cells: { row: number; column: number }[]): string[] {
  return cells.map(({ row, column }) => keyOf(row, column));
}

function requestBytes(cells: (EditedCell | EditedFormat)[]): number {
  const sent = cells.map(({ openedAt, ...cell }) => ({ ...cell, baseVersion: openedAt }));
  return new TextEncoder().encode(JSON.stringify(sent)).length;
}

function isTooLarge(cells: EditedCell[], formats: EditedFormat[]): boolean {
  const contentBytes = requestBytes(cells);
  return (
    contentBytes > REQUEST_BYTES_MAX ||
    contentBytes + requestBytes(formats) > FORMATTED_REQUEST_BYTES_MAX
  );
}

export function createOpenSheet({
  load,
  send,
  fetchMissed,
  live,
  onConflict,
  onStructureRefused,
  onUndoIncomplete,
  onEditsForbidden,
  onFormatsRefused,
  calculation,
  retryDelayMs,
}: OpenSheetDependencies): OpenSheet {
  const listeners = new Set<() => void>();
  const server = createServerCopy((saved) => {
    shiftOwnState(saved);
    edits.redraw();
    if (saved.change.type !== 'RESTORE') values.shift(saved.change);
  });
  const edits = createEditQueue((after) => server.structureChangesAfter(after));
  const presence = createPresence();
  const history = createUndoHistory();
  const directions = new Map<string, Direction>();
  let selected: Selection | null = null;
  let ownEdits = 0;
  let ownEditAt = new Map<string, number>();

  const structureListeners = new Set<(saved: SavedStructureChange) => void>();

  function shiftedEditTimes(change: SavedStructureChange['change']): Map<string, number> {
    const shifted = new Map<string, number>();
    if (change.type === 'RESTORE') return shifted;
    for (const [key, ownEdit] of ownEditAt) {
      const moved = positionAfter(change, addressOf(key));
      if (moved) shifted.set(keyOf(moved.row, moved.column), ownEdit);
    }
    return shifted;
  }

  function shiftOwnState({ version, change }: SavedStructureChange) {
    edits.shift(change);
    ownEditAt = shiftedEditTimes(change);
    for (const listener of structureListeners) listener({ version, change });
  }

  function editedSince(row: number, column: number, ownEdit: number): boolean {
    return (ownEditAt.get(keyOf(row, column)) ?? 0) > ownEdit;
  }
  let meta: SheetMeta | null = null;
  let view: SheetView = {
    header: null,
    loadError: null,
    pending: 0,
    offline: false,
    liveDown: false,
    deleted: false,
    error: null,
    calculationStopped: false,
    canUndo: false,
    canRedo: false,
  };
  let draining = false;
  let runningCatchUp: Promise<void> | null = null;
  let catchUpAgain = false;
  let failedCatchUps = 0;
  let stopped = false;
  let openCount = 0;

  const contentAt = (key: string) => edits.drawnContentAt(key) ?? server.contentAt(key) ?? '';

  function* allKeys() {
    yield* server.keys();
    yield* edits.drawnKeys();
  }

  const values = createCellValues(calculation, {
    contentAt,
    allKeys,
    onValues: () => publish(),
    onStopped: () => publish({ calculationStopped: true }),
  });

  function headerNow(): SheetHeader | null {
    if (meta === null) return null;
    return { ...meta, rowCount: grownRowCount(server.rowCount, edits.waitingRows()) };
  }

  function publish(changes: Partial<SheetView> = {}) {
    view = {
      ...view,
      ...changes,
      header: headerNow(),
      pending: edits.size,
      canUndo: history.canStep('undo'),
      canRedo: history.canStep('redo'),
    };
    for (const listener of listeners) listener();
  }

  function showChanges(changed: Set<string>) {
    edits.forgetAnsweredUpTo(server.version, changed);
    values.markChanged(changed);
    if (server.isAhead()) void catchUp();
    publish();
  }

  function receive(operation: LoggedOperation) {
    const changed = new Set<string>();
    server.receive(operation, changed);
    showChanges(changed);
  }

  async function reload() {
    const sheet = await load();
    if (!stopped) showReloaded(sheet);
  }

  function showReloaded(sheet: SheetContent) {
    meta = { id: sheet.id, name: sheet.name, role: sheet.role };
    const changed = new Set<string>();
    server.reset(sheet, changed);
    view = { ...view, loadError: null };
    showChanges(changed);
  }

  async function reloadAfterAbsence(missed: MissedOperations) {
    const before = server.version;
    const sheet = await load();
    let known = missed;
    while (!stopped && known.version < sheet.version) known = await fetchMissed(before);
    if (stopped) return;
    server.rememberStructureChanges(known.structureChanges);
    const skipped = known.structureChanges
      .filter(({ version }) => version > before && version <= sheet.version)
      .sort((first, second) => first.version - second.version);
    const drawnBefore = edits.drawnKeys();
    for (const saved of skipped) shiftOwnState(saved);
    showReloaded(sheet);
    edits.redraw();
    showChanges(new Set([...drawnBefore, ...edits.drawnKeys()]));
  }

  async function catchUpOnce() {
    const missed = await fetchMissed(server.version);
    if (stopped) return;
    server.rememberStructureChanges(missed.structureChanges);
    if (missed.operations.length === 0 && missed.version > server.version) {
      await reloadAfterAbsence(missed);
      return;
    }
    const changed = new Set<string>();
    for (const operation of missed.operations) server.receive(operation, changed);
    showChanges(changed);
  }

  function catchUp(): Promise<void> {
    if (runningCatchUp) {
      catchUpAgain = true;
      return runningCatchUp;
    }
    runningCatchUp = catchUpUntilCurrent().finally(() => {
      runningCatchUp = null;
    });
    return runningCatchUp;
  }

  async function catchUpUntilCurrent() {
    do {
      catchUpAgain = false;
      try {
        await catchUpOnce();
        failedCatchUps = 0;
      } catch (failure) {
        const code = errorCodeOf(failure);
        if (code !== 'SERVER_UNAVAILABLE' && code !== 'INTERNAL_ERROR') {
          publish({ error: code });
          return;
        }
        catchUpAgain = true;
        await pause(retryDelayMs * 2 ** Math.min(failedCatchUps++, LONGEST_CATCH_UP_BACKOFF));
      }
    } while (catchUpAgain && !stopped);
  }

  function retryOf(
    change: StructureChange,
    addressedAt: number,
    version: number,
  ): StructureRetry | null {
    if (isInsert(change) || server.version < version) return null;
    let lines: Lines | null = { first: change.at, last: change.at + change.count - 1 };
    for (const saved of server.structureChangesAfter(addressedAt)) {
      if (saved.version > version) break;
      if (saved.change.type === 'RESTORE') return null;
      lines = linesAfter(saved.change, lines);
      if (!lines) return null;
    }
    return {
      change: { type: change.type, at: lines.first, count: lines.last - lines.first + 1 },
      version,
    };
  }

  async function reportStructureRefusal(
    refusal: StructureRefusal,
    change: StructureChange,
    addressedAt: number,
    version: number,
  ) {
    if (refusal.code === 'CHANGED_MEANWHILE' && server.version < version) await catchUp();
    if (stopped) return;
    const retry =
      refusal.code === 'CHANGED_MEANWHILE' ? retryOf(change, addressedAt, version) : null;
    onStructureRefused({ refusal, change, retry });
  }

  function isSaved({ operationId, version }: Action): boolean {
    if (version === null) return false;
    const operation = server.operationAt(version);
    return !operation || operation.operationId === operationId;
  }

  async function confirmSaved({ operationId, addressedAt }: QueuedEdit, version: number) {
    if (version <= addressedAt) {
      discardAction(operationId);
      return undefined;
    }
    history.accept(operationId, version);
    publish();
    if (version > server.version) await catchUp();
    if (stopped) return;
    const operation = server.operationAt(version);
    if (operation && operation.operationId !== operationId) {
      history.discard(operationId);
      publish();
    }
    return operation?.operationId === operationId ? operation : undefined;
  }

  function discardAction(operationId: string) {
    history.discard(operationId);
    directions.delete(operationId);
    publish();
  }

  async function settleUndo(edit: QueuedEdit, result: OperationResult) {
    const { operationId } = edit;
    edits.settleFirst(result);
    const direction = directions.get(operationId) ?? 'undo';
    directions.delete(operationId);
    const { rejected, rejectedFormats = [], refusal } = result;
    const skipped = [...rejected, ...rejectedFormats];
    if (refusal || skipped.length > 0) onUndoIncomplete?.({ direction, skipped, refusal });
    if (refusal) {
      discardAction(operationId);
      return;
    }
    const operation = await confirmSaved(edit, result.version);
    if (operation?.change.type === 'SET_CONTENT') {
      edits.acceptOwn(operation.change.cells, operation.version);
      edits.acceptOwnFormats(operation.change.formats ?? [], operation.version);
    }
  }

  function settleStructure(edit: QueuedEdit, change: StructureChange, result: OperationResult) {
    edits.settleFirst(result);
    if (result.refusal) {
      discardAction(edit.operationId);
      void reportStructureRefusal(result.refusal, change, edit.addressedAt, result.version);
    } else void confirmSaved(edit, result.version);
  }

  function reportRefusedFormats({ rejectedFormats = [] }: OperationResult) {
    if (rejectedFormats.length === 0) return;
    const changedBy = [...new Set(rejectedFormats.map(({ changedBy }) => changedBy))];
    onFormatsRefused?.({ count: rejectedFormats.length, changedBy: changedBy.filter(Boolean) });
  }

  function movedRefusal(
    { allOrNothing, operationId, sent }: QueuedEdit,
    { rejectedFormats = [] }: OperationResult,
    lost: LostCell[],
  ): Conflict | null {
    if (!allOrNothing || sent.length === 0 || lost.length > 0) return null;
    if (rejectedFormats.length === 0) return null;
    return {
      moved: true,
      operationId,
      cells: rejectedFormats.map(({ row, column }) => ({
        row,
        column,
        yourContent: '',
        refusedAt: ownEdits,
        deleted: false,
      })),
      changedBy: [...new Set(rejectedFormats.map(({ changedBy }) => changedBy))],
    };
  }

  function settle(edit: QueuedEdit, result: OperationResult) {
    if (edit.width) {
      edits.settleFirst(result);
      void confirmSaved(edit, result.version);
      return;
    }
    if (edit.structure) {
      settleStructure(edit, edit.structure.change, result);
      return;
    }
    if (edit.restore !== undefined) {
      edits.settleFirst(result);
      void confirmSaved(edit, result.version);
      return;
    }
    const lost = edits.settleFirst(result);
    const changed = new Set(keysOf(drawnCellsOf(edit)));
    const { cells, formats } = acceptedPart(edit, result);
    const acceptedAny = cells.length + formats.length > 0;
    if (acceptedAny && result.version === server.version + 1) {
      server.receive(
        {
          version: result.version,
          operationId: edit.operationId,
          change: { type: 'SET_CONTENT', cells, ...(formats.length > 0 && { formats }) },
        },
        changed,
      );
    }
    showChanges(changed);
    const refusedMove = movedRefusal(edit, result, lost);
    if (refusedMove) onConflict(refusedMove);
    else reportRefusedFormats(result);
    if (acceptedAny) void confirmSaved(edit, result.version);
    else {
      discardAction(edit.operationId);
      if (result.version > server.version) void catchUp();
    }
    if (lost.length > 0) onConflict(conflictOf(lost, edit, ownEdits));
  }

  async function sendFirst(edit: QueuedEdit) {
    if (edit.undo && !isSaved(edit.undo)) {
      edits.dropFirst();
      discardAction(edit.operationId);
      return;
    }
    const result = await send(edits.requestOf(edit));
    if (stopped) return;
    publish({ offline: false, error: null });
    if (edit.undo) await settleUndo(edit, result);
    else settle(edits.first() ?? edit, result);
    publish();
  }

  async function readdressFirst() {
    await catchUp();
    const outdated = edits.first();
    if (stopped || !outdated) return;
    const { lost, refusal } = edits.readdressFirst(server.version);
    if (!edits.isWaiting(outdated.operationId)) history.discard(outdated.operationId);
    publish();
    if (lost.length > 0) onConflict(conflictOf(lost, outdated, ownEdits));
    if (refusal && outdated.structure) {
      void reportStructureRefusal(
        refusal,
        outdated.structure.change,
        outdated.addressedAt,
        server.version,
      );
    }
  }

  async function handleSendFailure(edit: QueuedEdit, failure: unknown) {
    const code = errorCodeOf(failure);
    if (code === 'SERVER_UNAVAILABLE') {
      publish({ offline: true });
      await pause(retryDelayMs);
      return;
    }
    if (code === 'SHEET_OUTDATED') {
      await readdressFirst();
      return;
    }
    if (code === 'INTERNAL_ERROR' && edits.failFirst() <= INTERNAL_ERROR_RETRIES) {
      await pause(retryDelayMs);
      return;
    }
    const dropped = edits.first() ?? edit;
    edits.dropFirst();
    history.discard(dropped.operationId);
    values.markChanged(keysOf(drawnCellsOf(dropped)));
    publish({ offline: false, error: code });
    const forbidden = code === 'FORBIDDEN' ? drawnCellsOf(dropped) : [];
    if (forbidden.length > 0) onEditsForbidden?.(forbidden);
  }

  async function drain() {
    if (draining) return;
    draining = true;
    try {
      for (let edit = edits.first(); edit && !stopped; edit = edits.first()) {
        try {
          await sendFirst(edit);
        } catch (failure) {
          await handleSendFailure(edit, failure);
        }
      }
    } finally {
      draining = false;
    }
  }

  function versionSeenAt(row: number, column: number) {
    const key = keyOf(row, column);
    return edits.waitingOpenedAt(key) ?? Math.max(server.version, edits.answeredVersionAt(key));
  }

  function formatSeenAt(row: number, column: number) {
    const key = keyOf(row, column);
    return (
      edits.waitingFormatOpenedAt(key) ??
      Math.max(server.version, edits.answeredFormatVersionAt(key))
    );
  }

  function editCells(
    cells: CellEdit[],
    allOrNothing = false,
    operationId?: string,
    formats: FormatEdit[] = [],
  ): EditRefusal | null {
    if (meta === null || meta.role === 'VIEWER' || view.deleted) return null;
    if (cells.length + formats.length === 0) return null;
    if (cells.length > CHANGED_CELLS_MAX || formats.length > CHANGED_CELLS_MAX) {
      return 'TOO_MANY_CELLS';
    }
    const formatted = formats.map(({ row, column, format }) => ({
      row,
      column,
      format,
      openedAt: formatSeenAt(row, column),
    }));
    const edited = cells.map(({ row, column, content, openedAt }) => ({
      row,
      column,
      content,
      openedAt: openedAt ?? versionSeenAt(row, column),
    }));
    if (isTooLarge(edited, formatted)) return 'REQUEST_TOO_LARGE';
    values.resume();
    const edit = { cells: edited, formats: formatted, allOrNothing };
    history.record(edits.add(edit, server.version, operationId), allOrNothing);
    ownEdits++;
    for (const { row, column } of cells) ownEditAt.set(keyOf(row, column), ownEdits);
    values.markChanged(keysOf(cells));
    publish({ calculationStopped: false });
    void drain();
    return null;
  }

  function setColumnWidth(column: number, width: number | null) {
    if (meta === null || meta.role === 'VIEWER' || view.deleted) return;
    if (widthOf(column) === (width ?? undefined)) return;
    history.record(edits.addWidth(column, width, server.version), false);
    publish();
    void drain();
  }

  function widthOf(column: number): number | undefined {
    const drawn = edits.drawnWidthOf(column);
    return drawn === undefined ? server.widthOf(column) : (drawn ?? undefined);
  }

  function formatAt(key: string): CellFormat | null {
    const drawn = edits.drawnFormatAt(key);
    return drawn === undefined ? (server.formatAt(key) ?? null) : drawn;
  }

  function changeStructure(change: StructureChange, seen?: StructureSeen): boolean {
    if (meta === null || meta.role === 'VIEWER' || view.deleted) return false;
    const operationId = edits.addStructure(
      change,
      seen?.baseVersion ?? server.version,
      seen?.addressedAt ?? server.version,
    );
    history.record(operationId, false);
    publish();
    void drain();
    return true;
  }

  function restoreVersion(version: number): boolean {
    if (meta === null || meta.role === 'VIEWER' || view.deleted) return false;
    history.record(edits.addRestore(version, server.version), false);
    publish();
    void drain();
    return true;
  }

  function stepHistory(direction: Direction) {
    if (meta === null || meta.role === 'VIEWER' || view.deleted) return;
    const operationId = crypto.randomUUID();
    const target = history.step(direction, operationId);
    if (!target) return;
    directions.set(operationId, direction);
    edits.addUndo(target, server.version, operationId);
    publish();
    void drain();
  }

  function editInParts(cells: CellEdit[]): EditRefusal | null {
    for (let start = 0; start < cells.length; start += CHANGED_CELLS_MAX) {
      const refusal = editFitting(cells.slice(start, start + CHANGED_CELLS_MAX));
      if (refusal) return refusal;
    }
    return null;
  }

  function editFitting(cells: CellEdit[]): EditRefusal | null {
    const refusal = editCells(cells);
    if (refusal !== 'REQUEST_TOO_LARGE' || cells.length === 1) return refusal;
    const middle = Math.ceil(cells.length / 2);
    return editFitting(cells.slice(0, middle)) ?? editFitting(cells.slice(middle));
  }

  function edit(row: number, column: number, content: string, openedAt?: number) {
    editCells([{ row, column, content, openedAt }]);
  }

  function openLive(opened: number) {
    const isCurrent = () => opened === openCount;
    live.open({
      joined: (version, participantId) => {
        if (!isCurrent()) return;
        presence.setOwnId(participantId);
        publish({ liveDown: false });
        if (version > server.version) void catchUp();
      },
      presence: (participants) => {
        if (isCurrent()) presence.update(participants);
      },
      operation: (operation) => {
        if (isCurrent()) receive(operation);
      },
      lost: () => {
        if (!isCurrent()) return;
        presence.clear();
        publish({ liveDown: true });
      },
      role: (role) => {
        if (!isCurrent() || meta === null || meta.role === role) return;
        meta = { ...meta, role };
        if (role === 'VIEWER') {
          selected = null;
          live.select(null);
        }
        publish();
      },
      closed: () => {
        if (!isCurrent()) return;
        stopped = true;
        presence.clear();
        publish({ deleted: true });
      },
    });
  }

  function select(selection: Selection | null) {
    if (meta === null || meta.role === 'VIEWER') return;
    if (sameSelection(selected, selection)) return;
    selected = selection;
    live.select(selection);
  }

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getView: () => view,
    presence,
    getVersion: () => server.version,
    versionSeenAt,
    getCell: (row, column) => contentAt(keyOf(row, column)),
    getFormat: (row, column) => formatAt(keyOf(row, column)),
    getColumnWidth: widthOf,
    formatCells: (formats) => editCells([], false, undefined, formats),
    setColumnWidth,
    getValue: (row, column) => values.valueAt(keyOf(row, column)),
    async start() {
      stopped = false;
      const opened = ++openCount;
      try {
        await reload();
      } catch (failure) {
        publish({ loadError: errorCodeOf(failure) });
        return;
      }
      if (opened !== openCount || stopped) return;
      openLive(opened);
      void drain();
    },
    edit,
    editCells,
    changeStructure,
    restoreVersion,
    undo: () => stepHistory('undo'),
    redo: () => stepHistory('redo'),
    onStructureChange(listener) {
      structureListeners.add(listener);
      return () => {
        structureListeners.delete(listener);
      };
    },
    contentKeys: allKeys,
    *formatKeys() {
      yield* server.formatKeys();
      yield* edits.drawnFormatKeys();
    },
    isWaiting: (operationId) => edits.isWaiting(operationId),
    editedSince,
    restore: ({ cells }) => {
      const unchanged = cells.filter(
        ({ row, column, refusedAt, deleted }) => !deleted && !editedSince(row, column, refusedAt),
      );
      return editInParts(
        unchanged.map(({ row, column, yourContent }) => ({ row, column, content: yourContent })),
      );
    },
    select,
    dispose() {
      stopped = true;
      openCount++;
      live.close();
      presence.clear();
      values.dispose();
    },
  };
}
