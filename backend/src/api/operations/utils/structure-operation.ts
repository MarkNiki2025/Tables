import { isDeepStrictEqual } from 'node:util';
import type {
  CellContent,
  ColumnWidths,
  LoggedOperation,
  LoggedStructureChange,
  StructureChange,
  StructureRefusal,
  StructureRequest,
} from '@gridly/shared/contracts';
import {
  axisOf,
  carryStructureChange,
  COLUMN_COUNT,
  isInsert,
  lineCountOf,
  MAX_ROW_COUNT,
  rowCountAfter,
  widthsAfter,
} from '@gridly/shared/document';
import type { Prisma } from '#generated/prisma/client.js';
import { followFormulas } from './follow-formulas.js';
import { versionThatSplit } from './later-changes.js';
import {
  invalid,
  logOperation,
  lookOf,
  readAuthors,
  readChangesToCarry,
  type Author,
  type LockedSheet,
  type Outcome,
} from './operation-log.js';
import {
  formatsOf,
  readCellsIn,
  shiftColumns,
  shiftRows,
  type LineShift,
  type SheetArea,
  type StoredCell,
} from './sheet-rows.js';

export async function saveStructure(
  transaction: Prisma.TransactionClient,
  sheet: LockedSheet,
  authorId: string,
  { operationId, baseVersion, addressedAt, change: requested }: StructureRequest,
): Promise<Outcome> {
  if (baseVersion > sheet.version) throw invalid('baseVersion');
  if (addressedAt > sheet.version) throw invalid('addressedAt');

  const later = await readChangesToCarry(transaction, sheet.id, {
    after: addressedAt,
    upTo: sheet.version,
  });
  const change = carryStructureChange(requested, later);
  const unchanged = { version: sheet.version, rejected: [] };
  if (change === 'ALREADY_DELETED') return { result: unchanged };
  if (change === 'CHANGED_INSIDE') {
    const splitAt = versionThatSplit(requested, later);
    const authorAt = await readAuthors(transaction, sheet.id, [splitAt]);
    return { result: { ...unchanged, refusal: changedMeanwhile([authorAt(splitAt)]) } };
  }

  const removed = await readRemoved(transaction, sheet.id, change);
  const refusal = isInsert(change)
    ? findFilledEdge(removed)
    : await findUnseenEdits(transaction, sheet.id, authorId, baseVersion, removed);
  if (refusal) return { result: { ...unchanged, refusal } };

  return saveLines(transaction, sheet, { operationId, userId: authorId, change }, removed);
}

export async function saveLines(
  transaction: Prisma.TransactionClient,
  sheet: LockedSheet,
  {
    operationId,
    userId,
    change,
  }: { operationId: string; userId: string; change: LoggedStructureChange },
  removed: StoredCell[],
): Promise<Outcome> {
  const notRestorable = await moveLines(transaction, sheet.id, change);
  const version = sheet.version + 1;
  const columnWidths = widthsAfter(sheet.columnWidths, change);
  const accepted = await logOperation(transaction, sheet.id, {
    version,
    operationId,
    authorId: userId,
    change,
    rowCount: rowCountAfter(change, sheet.rowCount),
    columnWidths,
    previous: [
      ...removed
        .filter(({ content }) => content !== '')
        .map(({ row, column, content }) => ({ row, column, content })),
      ...notRestorable,
    ],
    previousLook: lookOf(formatsOf(removed), replacedWidths(change, sheet, columnWidths)),
  });
  return { result: { version, rejected: [] }, accepted };
}

export function replacedWidths(
  change: StructureChange,
  { columnWidths: before }: LockedSheet,
  after: ColumnWidths,
): ColumnWidths | undefined {
  const hasWidths = Object.keys(before).length + Object.keys(after).length > 0;
  return axisOf(change) === 'column' && hasWidths ? before : undefined;
}

export async function moveLines(
  transaction: Prisma.TransactionClient,
  sheetId: string,
  change: StructureChange,
): Promise<CellContent[]> {
  const notRestorable = await followFormulas(transaction, sheetId, change);
  const shiftLines = axisOf(change) === 'row' ? shiftRows : shiftColumns;
  await shiftLines(transaction, sheetId, shiftOf(change));
  return notRestorable;
}

export function readRemoved(
  transaction: Prisma.TransactionClient,
  sheetId: string,
  change: StructureChange,
): Promise<StoredCell[]> {
  return readCellsIn(transaction, sheetId, removedArea(change, shiftOf(change)));
}

export async function repeatStructure(
  transaction: Prisma.TransactionClient,
  sheet: LockedSheet,
  { addressedAt, change }: StructureRequest,
  saved: LoggedOperation,
): Promise<Outcome> {
  const later = await readChangesToCarry(transaction, sheet.id, {
    after: addressedAt,
    upTo: saved.version - 1,
  });
  if (!isDeepStrictEqual(carryStructureChange(change, later), saved.change)) {
    throw invalid('operationId');
  }
  return { result: { version: saved.version, rejected: [] }, accepted: saved };
}

function shiftOf(change: StructureChange): LineShift {
  const { at, count } = change;
  const lineCount = lineCountOf(change);
  return isInsert(change)
    ? {
        removedFirst: lineCount - count,
        removedLast: lineCount - 1,
        movedFrom: at,
        offset: count,
      }
    : { removedFirst: at, removedLast: at + count - 1, movedFrom: at + count, offset: -count };
}

function removedArea(change: StructureChange, { removedFirst, removedLast }: LineShift): SheetArea {
  return axisOf(change) === 'row'
    ? {
        firstRow: removedFirst,
        lastRow: removedLast,
        firstColumn: 0,
        lastColumn: COLUMN_COUNT - 1,
      }
    : {
        firstRow: 0,
        lastRow: MAX_ROW_COUNT - 1,
        firstColumn: removedFirst,
        lastColumn: removedLast,
      };
}

export function findFilledEdge(removed: StoredCell[]): StructureRefusal | null {
  return removed.some(({ content }) => content !== '') ? { code: 'LAST_LINE_NOT_EMPTY' } : null;
}

async function findUnseenEdits(
  transaction: Prisma.TransactionClient,
  sheetId: string,
  userId: string,
  baseVersion: number,
  removed: StoredCell[],
): Promise<StructureRefusal | null> {
  const unseen = removed
    .flatMap(({ contentVersion, formatVersion }) => [contentVersion, formatVersion ?? 0])
    .filter((version) => version > baseVersion);
  if (unseen.length === 0) return null;
  const authorAt = await readAuthors(transaction, sheetId, unseen);
  const others = unseen.map(authorAt).filter(({ id }) => id !== userId);
  return others.length > 0 ? changedMeanwhile(others) : null;
}

export function changedMeanwhile(authors: Author[]): StructureRefusal {
  return { code: 'CHANGED_MEANWHILE', changedBy: [...new Set(authors.map(({ name }) => name))] };
}
