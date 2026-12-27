import {
  loggedStructureChangeSchema,
  type CellContent,
  type LoggedOperation,
  type LoggedStructureChange,
  type SheetChange,
  type UndoRequest,
} from '@gridly/shared/contracts';
import {
  applyChange,
  cellKey,
  CHANGED_CELLS_MAX,
  CONTENT_MAX_LENGTH,
  isInsert,
  returnLines,
  reverseOf,
  rowCountAfter,
  widthsAfter,
  type ReturnedLines,
} from '@gridly/shared/document';
import type { Prisma } from '#generated/prisma/client.js';
import { undoColumnWidth } from './column-width-operation.js';
import { refuseOverfilling } from './filled-cells.js';
import { StructureRefusedError } from './follow-formulas.js';
import { carryLines, readChangesSince, versionThatSplit } from './later-changes.js';
import {
  invalid,
  logOperation,
  lookOf,
  readAuthors,
  readReplaced,
  toSavedStructureChange,
  type LockedSheet,
  type LoggedLines,
  type LoggedWidth,
  type Outcome,
  type Replaced,
} from './operation-log.js';
import { formatsOf, readRows, writeRows, type StoredCell } from './sheet-rows.js';
import {
  changedMeanwhile,
  findFilledEdge,
  moveLines,
  readRemoved,
  replacedWidths,
  saveLines,
} from './structure-operation.js';
import { undoCells } from './undo-cells.js';

export interface Undo extends Replaced {
  sheet: LockedSheet;
  userId: string;
  operationId: string;
  undoes: number;
  later: LoggedLines[];
}

export async function saveUndo(
  transaction: Prisma.TransactionClient,
  sheet: LockedSheet,
  userId: string,
  { operationId, allOrNothing = false, change: { version: undoes } }: UndoRequest,
  undone: SheetChange | LoggedStructureChange | LoggedWidth,
): Promise<Outcome> {
  const replaced = await readReplaced(transaction, sheet.id, undoes);
  const later = await readChangesSince(transaction, sheet, undoes);
  const undo = { sheet, userId, operationId, undoes, later, ...replaced };
  if (undone.type === 'SET_CONTENT') return undoCells(transaction, undo, undone, allOrNothing);
  if (undone.type === 'SET_COLUMN_WIDTH') return undoColumnWidth(transaction, undo, undone);
  return isInsert(undone)
    ? undoInsert(transaction, undo, undone)
    : undoDelete(transaction, undo, undone);
}

export function repeatUndo(version: number, saved: LoggedOperation): Outcome {
  if (saved.change.type === 'IMPORT' || saved.change.undoes !== version)
    throw invalid('operationId');
  return { result: { version: saved.version, rejected: [] }, accepted: saved };
}

async function undoInsert(
  transaction: Prisma.TransactionClient,
  { sheet, userId, operationId, undoes, later }: Undo,
  inserted: LoggedStructureChange,
): Promise<Outcome> {
  const deletion = reverseOf(inserted);
  const change = carryLines(deletion, later);
  if (change === 'ALREADY_DELETED') return nothingChanged(sheet);
  if (change === 'CHANGED_INSIDE') {
    const splitAt = versionThatSplit(deletion, later.map(toSavedStructureChange));
    return refusedBecauseOf(transaction, sheet, [splitAt]);
  }

  const removed = await readRemoved(transaction, sheet.id, change);
  const filledAt = removed.flatMap(versionsInUse);
  const authorAt = await readAuthors(transaction, sheet.id, filledAt);
  const byOthers = filledAt.filter((version) => authorAt(version).id !== userId);
  if (byOthers.length > 0) return refusedBecauseOf(transaction, sheet, byOthers);

  return saveLines(
    transaction,
    sheet,
    { operationId, userId, change: { ...change, undoes } },
    removed,
  );
}

async function undoDelete(
  transaction: Prisma.TransactionClient,
  { sheet, userId, operationId, undoes, previous, previousLook, later }: Undo,
  deleted: LoggedStructureChange,
): Promise<Outcome> {
  if (later.some(({ change }) => change.undoes === undoes)) return nothingChanged(sheet);
  if (previous.length + (previousLook?.formats.length ?? 0) > CHANGED_CELLS_MAX) {
    return nothingChanged(sheet, { code: 'UNDO_TOO_LARGE' });
  }
  const changes = later.map(toSavedStructureChange);
  const lines = returnLines(deleted, previous, changes, previousLook);
  if (!lines) {
    const blockedAt = changes.findIndex(
      (_, index) => !returnLines(deleted, [], changes.slice(0, index + 1)),
    );
    return refusedBecauseOf(transaction, sheet, [changes[blockedAt]!.version]);
  }

  const { insert, formats } = lines;
  const pushedOut = await readRemoved(transaction, sheet.id, insert);
  const refusal = findFilledEdge(pushedOut);
  if (refusal) return nothingChanged(sheet, refusal);

  const formulas = await stillShown(transaction, sheet.id, lines);
  const cells = [...lines.cells, ...formulas.map(({ returned }) => returned)];
  refuseTooLong(cells);

  const notRestorable = await moveLines(transaction, sheet.id, insert);
  const version = sheet.version + 1;
  const rows = await readRows(
    transaction,
    sheet.id,
    [...cells, ...formats].map(({ row }) => row),
  );
  const applied = applyChange(
    rows,
    { type: 'SET_CONTENT', cells, formats },
    { baseVersion: sheet.version, version },
  );
  const rowCount = rowCountAfter(insert, sheet.rowCount);
  await refuseOverfilling(transaction, sheet.id, rowCount, applied);
  await writeRows(transaction, sheet.id, applied.changedRows);

  const columnWidths = { ...widthsAfter(sheet.columnWidths, insert), ...lines.columnWidths };
  const replaced = [...notRestorable, ...formulas.map(({ shown }) => shown)];
  const accepted = await logOperation(transaction, sheet.id, {
    version,
    operationId,
    authorId: userId,
    change: loggedStructureChangeSchema.parse({
      ...insert,
      cells,
      ...(formats.length > 0 && { formats }),
      ...(Object.keys(lines.columnWidths).length > 0 && { columnWidths: lines.columnWidths }),
      undoes,
    }),
    rowCount,
    columnWidths,
    previous: [...new Map(replaced.map((cell) => [cellKey(cell), cell])).values()],
    previousLook: lookOf(formatsOf(pushedOut), replacedWidths(insert, sheet, columnWidths)),
  });
  return { result: { version, rejected: [] }, accepted };
}

function versionsInUse(cell: StoredCell): number[] {
  const { content, contentVersion, format, formatVersion } = cell;
  return [...(content === '' ? [] : [contentVersion]), ...(format ? [formatVersion ?? 0] : [])];
}

async function stillShown(
  transaction: Prisma.TransactionClient,
  sheetId: string,
  { formulas }: ReturnedLines,
): Promise<ReturnedLines['formulas']> {
  const rows = await readRows(
    transaction,
    sheetId,
    formulas.map(({ shown }) => shown.row),
  );
  return formulas.filter(
    ({ shown: { row, column, content } }) => rows.get(row)?.[column]?.content === content,
  );
}

function refuseTooLong(cells: CellContent[]): void {
  const tooLong = cells.find(({ content }) => content.length > CONTENT_MAX_LENGTH);
  if (!tooLong) return;
  const { row, column } = tooLong;
  throw new StructureRefusedError({ code: 'FORMULA_TOO_LONG', row, column });
}

async function refusedBecauseOf(
  transaction: Prisma.TransactionClient,
  sheet: LockedSheet,
  versions: number[],
): Promise<Outcome> {
  const authorAt = await readAuthors(transaction, sheet.id, versions);
  return nothingChanged(sheet, changedMeanwhile(versions.map(authorAt)));
}

function nothingChanged(
  { version }: LockedSheet,
  refusal?: NonNullable<Outcome['result']['refusal']>,
): Outcome {
  return { result: { version, rejected: [], ...(refusal && { refusal }) } };
}
