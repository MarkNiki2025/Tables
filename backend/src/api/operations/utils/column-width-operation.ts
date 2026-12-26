import type {
  ColumnWidthRequest,
  LoggedOperation,
  SavedStructureChange,
} from '@gridly/shared/contracts';
import { axisOf, carryPosition, withColumnWidth } from '@gridly/shared/document';
import type { Prisma } from '#generated/prisma/client.js';
import {
  invalid,
  logOperation,
  lookOf,
  readChangesToCarry,
  readOtherWidthChanges,
  readStructureChanges,
  toSavedStructureChange,
  type LockedSheet,
  type LoggedWidth,
  type Outcome,
} from './operation-log.js';
import type { Undo } from './undo-operation.js';

interface NewWidth {
  operationId: string;
  userId: string;
  column: number;
  width: number | null;
  undoes?: number;
}

export async function saveColumnWidth(
  transaction: Prisma.TransactionClient,
  sheet: LockedSheet,
  userId: string,
  { operationId, addressedAt, change: { column: sent, width } }: ColumnWidthRequest,
): Promise<Outcome> {
  if (addressedAt > sheet.version) throw invalid('addressedAt');
  const later = await readChangesToCarry(transaction, sheet.id, {
    after: addressedAt,
    upTo: sheet.version,
  });
  const column = carryColumn(sent, later);
  if (column === null) return nothingSaved(sheet);
  return writeWidth(transaction, sheet, { operationId, userId, column, width });
}

export async function repeatColumnWidth(
  transaction: Prisma.TransactionClient,
  sheet: LockedSheet,
  { addressedAt, change: { column, width } }: ColumnWidthRequest,
  saved: LoggedOperation,
): Promise<Outcome> {
  const { change } = saved;
  const later = await readChangesToCarry(transaction, sheet.id, {
    after: addressedAt,
    upTo: saved.version - 1,
  });
  const isSameRequest =
    change.type === 'SET_COLUMN_WIDTH' &&
    change.undoes === undefined &&
    change.width === width &&
    change.column === carryColumn(column, later);
  if (!isSameRequest) throw invalid('operationId');
  return { result: { version: saved.version, rejected: [] }, accepted: saved };
}

export async function undoColumnWidth(
  transaction: Prisma.TransactionClient,
  { sheet, userId, operationId, undoes, previousLook, later }: Undo,
  undone: LoggedWidth,
): Promise<Outcome> {
  const column = carryColumn(undone.column, later.map(toSavedStructureChange));
  if (column === null || widthOf(sheet, column) !== undone.width) return nothingSaved(sheet);
  if (await wasChangedByOther(transaction, sheet, userId, undoes, column)) {
    return nothingSaved(sheet);
  }
  const width = previousLook?.columnWidths?.[undone.column] ?? null;
  return writeWidth(transaction, sheet, { operationId, userId, column, width, undoes });
}

async function writeWidth(
  transaction: Prisma.TransactionClient,
  sheet: LockedSheet,
  { operationId, userId, column, width, undoes }: NewWidth,
): Promise<Outcome> {
  if (widthOf(sheet, column) === width) return nothingSaved(sheet);
  const version = sheet.version + 1;
  const accepted = await logOperation(transaction, sheet.id, {
    version,
    operationId,
    authorId: userId,
    change: {
      type: 'SET_COLUMN_WIDTH',
      column,
      width,
      ...(undoes === undefined ? {} : { undoes }),
    },
    rowCount: sheet.rowCount,
    columnWidths: withColumnWidth(sheet.columnWidths, column, width),
    previous: [],
    previousLook: lookOf([], sheet.columnWidths),
  });
  return { result: { version, rejected: [] }, accepted };
}

async function wasChangedByOther(
  transaction: Prisma.TransactionClient,
  sheet: LockedSheet,
  userId: string,
  since: number,
  column: number,
): Promise<boolean> {
  const range = { after: since, upTo: sheet.version };
  const others = await readOtherWidthChanges(transaction, sheet.id, userId, range);
  if (others.length === 0) return false;
  const moves = await readStructureChanges(transaction, sheet.id, range);
  return others.some(({ version, change }) => {
    const later = moves.filter((move) => move.version > version);
    return carryColumn(change.column, later) === column;
  });
}

function carryColumn(column: number, later: SavedStructureChange[]): number | null {
  const carried = carryPosition({ row: 0, column }, later.filter(movesColumns));
  return 'cell' in carried ? carried.cell.column : null;
}

function movesColumns({ change }: SavedStructureChange): boolean {
  return change.type === 'RESTORE' || axisOf(change) === 'column';
}

function widthOf({ columnWidths }: LockedSheet, column: number): number | null {
  return columnWidths[column] ?? null;
}

function nothingSaved({ version }: LockedSheet): Outcome {
  return { result: { version, rejected: [] } };
}
