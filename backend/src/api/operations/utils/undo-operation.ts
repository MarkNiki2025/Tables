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
  carryCell,
  cellKey,
  CHANGED_CELLS_MAX,
  CONTENT_MAX_LENGTH,
  isInsert,
  returnLines,
  reverseOf,
  rowCountAfter,
  type ReturnedLines,
} from '@gridly/shared/document';
import type { Prisma } from '#generated/prisma/client.js';
import { carryCells, type CarriedCell } from './carry-cells.js';
import { describeRejected, logCells, rowsOf } from './cell-operation.js';
import { StructureRefusedError } from './follow-formulas.js';
import { carryLines, readChangesSince, versionThatSplit } from './later-changes.js';
import {
  invalid,
  logOperation,
  readAuthors,
  readPrevious,
  toSavedStructureChange,
  type LockedSheet,
  type LoggedLines,
  type Outcome,
} from './operation-log.js';
import { readRows, writeRows } from './sheet-rows.js';
import {
  changedMeanwhile,
  findFilledEdge,
  moveLines,
  readRemoved,
  saveLines,
} from './structure-operation.js';

interface Undo {
  sheet: LockedSheet;
  userId: string;
  operationId: string;
  undoes: number;
  previous: CellContent[];
  later: LoggedLines[];
}

export async function saveUndo(
  transaction: Prisma.TransactionClient,
  sheet: LockedSheet,
  userId: string,
  { operationId, allOrNothing = false, change: { version: undoes } }: UndoRequest,
  undone: SheetChange | LoggedStructureChange,
): Promise<Outcome> {
  const previous = await readPrevious(transaction, sheet.id, undoes);
  const later = await readChangesSince(transaction, sheet, undoes);
  const undo = { sheet, userId, operationId, undoes, previous, later };
  if (undone.type === 'SET_CONTENT') return undoCells(transaction, undo, undone, allOrNothing);
  return isInsert(undone)
    ? undoInsert(transaction, undo, undone)
    : undoDelete(transaction, undo, undone);
}

export function repeatUndo(version: number, saved: LoggedOperation): Outcome {
  if (saved.change.undoes !== version) throw invalid('operationId');
  return { result: { version: saved.version, rejected: [] }, accepted: saved };
}

async function undoCells(
  transaction: Prisma.TransactionClient,
  { sheet, userId, operationId, undoes, previous, later }: Undo,
  { cells }: SheetChange,
  allOrNothing: boolean,
): Promise<Outcome> {
  const changes = later.map(toSavedStructureChange);
  const carried = carryCells(
    previous.map((cell) => ({ sent: cell, cell })),
    changes,
  );
  const rows = await readRows(transaction, sheet.id, rowsOf(carried));
  const currentAt = ({ cell }: CarriedCell) => rows.get(cell.row)?.[cell.column];
  const authorAt = await readAuthors(
    transaction,
    sheet.id,
    carried.kept.flatMap((cell) => currentAt(cell)?.contentVersion ?? []),
  );
  const written = new Map(cells.map((cell) => [cellKey(cell), cell]));
  const isOwn = (cell: CarriedCell) => {
    const current = currentAt(cell);
    const before = carryCell(written.get(cellKey(cell.sent))!, changes);
    return (
      'cell' in before &&
      before.cell.content === (current?.content ?? '') &&
      (!current || authorAt(current.contentVersion).id === userId)
    );
  };

  const version = sheet.version + 1;
  const own = new Set(carried.kept.filter(isOwn));
  const returned = [...own].map(({ cell }) => cell);
  const applied = applyChange(
    rows,
    { type: 'SET_CONTENT', cells: returned },
    { baseVersion: sheet.version, version },
  );
  const skipped = carried.kept.filter((cell) => !own.has(cell));
  const rejected = await describeRejected(
    transaction,
    sheet.id,
    rows,
    { kept: [], lost: carried.lost },
    skipped.map((skippedCell) => {
      const { row, column } = skippedCell.cell;
      const current = currentAt(skippedCell) ?? { content: '', contentVersion: undoes };
      return { row, column, ...current };
    }),
  );
  if (applied.accepted.length === 0 || (allOrNothing && rejected.length > 0)) {
    return { result: { version: sheet.version, rejected } };
  }
  const accepted = await logCells(transaction, sheet, { operationId, userId, undoes }, applied);
  return { result: { version, rejected }, accepted };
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
  const filledAt = removed
    .filter(({ content }) => content !== '')
    .map(({ contentVersion }) => contentVersion);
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
  { sheet, userId, operationId, undoes, previous, later }: Undo,
  deleted: LoggedStructureChange,
): Promise<Outcome> {
  if (later.some(({ change }) => change.undoes === undoes)) return nothingChanged(sheet);
  if (previous.length > CHANGED_CELLS_MAX) {
    return nothingChanged(sheet, { code: 'UNDO_TOO_LARGE' });
  }
  const changes = later.map(toSavedStructureChange);
  const lines = returnLines(deleted, previous, changes);
  if (!lines) {
    const blockedAt = changes.findIndex(
      (_, index) => !returnLines(deleted, [], changes.slice(0, index + 1)),
    );
    return refusedBecauseOf(transaction, sheet, [changes[blockedAt]!.version]);
  }

  const { insert } = lines;
  const refusal = findFilledEdge(await readRemoved(transaction, sheet.id, insert));
  if (refusal) return nothingChanged(sheet, refusal);

  const formulas = await stillShown(transaction, sheet.id, lines);
  const cells = [...lines.cells, ...formulas.map(({ returned }) => returned)];
  refuseTooLong(cells);

  const notRestorable = await moveLines(transaction, sheet.id, insert);
  const version = sheet.version + 1;
  const rows = await readRows(
    transaction,
    sheet.id,
    cells.map(({ row }) => row),
  );
  const { changedRows } = applyChange(
    rows,
    { type: 'SET_CONTENT', cells },
    { baseVersion: sheet.version, version },
  );
  await writeRows(transaction, sheet.id, changedRows);

  const replaced = [...notRestorable, ...formulas.map(({ shown }) => shown)];
  const accepted = await logOperation(transaction, sheet.id, {
    version,
    operationId,
    authorId: userId,
    change: loggedStructureChangeSchema.parse({ ...insert, cells, undoes }),
    rowCount: rowCountAfter(insert, sheet.rowCount),
    previous: [...new Map(replaced.map((cell) => [cellKey(cell), cell])).values()],
  });
  return { result: { version, rejected: [] }, accepted };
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
