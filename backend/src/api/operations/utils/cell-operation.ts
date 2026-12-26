import type {
  LoggedOperation,
  OperationRequest,
  OperationResult,
  SheetChange,
} from '@gridly/shared/contracts';
import {
  applyChange,
  grownRowCount,
  type AppliedChange,
  type RejectedCell,
  type SheetRows,
} from '@gridly/shared/document';
import type { Prisma } from '#generated/prisma/client.js';
import {
  carryCells,
  type CarriedCell,
  type CarriedCells,
  type LostCell,
  type RequestedCell,
} from './carry-cells.js';
import {
  invalid,
  logOperation,
  readAuthors,
  readChangesToCarry,
  readStructureChanges,
  type LockedSheet,
  type Outcome,
} from './operation-log.js';
import { readRows, writeRows } from './sheet-rows.js';

type Rejection = OperationResult['rejected'][number];

interface SavedCells {
  version: number;
  change: SheetChange;
}

export async function saveCells(
  transaction: Prisma.TransactionClient,
  sheet: LockedSheet,
  authorId: string,
  request: OperationRequest,
): Promise<Outcome> {
  const { operationId, baseVersion, addressedAt, allOrNothing } = request;
  refuseUnknownVersions(request, sheet.version);

  const later = await readChangesToCarry(transaction, sheet.id, {
    after: addressedAt,
    upTo: sheet.version,
  });
  const carried = carryCells(asSent(request.change.cells), later);
  const rows = await readRows(transaction, sheet.id, rowsOf(carried));
  const version = sheet.version + 1;
  const applied = applyChange(rows, changeOf(carried.kept), { baseVersion, version, allOrNothing });
  const rejected = await describeRejected(transaction, sheet.id, rows, carried, applied.rejected);

  const isRefusedWhole = allOrNothing === true && carried.lost.length > 0;
  if (isRefusedWhole || applied.accepted.length === 0) {
    return { result: { version: sheet.version, rejected } };
  }

  const accepted = await logCells(transaction, sheet, { operationId, userId: authorId }, applied);
  return { result: { version, rejected }, accepted };
}

export async function logCells(
  transaction: Prisma.TransactionClient,
  sheet: LockedSheet,
  { operationId, userId, undoes }: { operationId: string; userId: string; undoes?: number },
  { changedRows, accepted, previous }: AppliedChange,
): Promise<LoggedOperation> {
  await writeRows(transaction, sheet.id, changedRows);
  return logOperation(transaction, sheet.id, {
    version: sheet.version + 1,
    operationId,
    authorId: userId,
    change: {
      type: 'SET_CONTENT',
      cells: accepted,
      ...(undoes === undefined ? {} : { undoes }),
    },
    previous,
    rowCount: grownRowCount(
      sheet.rowCount,
      accepted.map(({ row }) => row),
    ),
  });
}

export async function repeatCells(
  transaction: Prisma.TransactionClient,
  sheet: LockedSheet,
  request: OperationRequest,
  { version, change }: SavedCells,
): Promise<Outcome> {
  if (change.undoes !== undefined) throw invalid('operationId');
  const { operationId, baseVersion, addressedAt, allOrNothing } = request;
  const beforeSave = await readChangesToCarry(transaction, sheet.id, {
    after: addressedAt,
    upTo: version - 1,
  });
  const whenSaved = carryCells(asSent(request.change.cells), beforeSave);
  const saved = new Map(change.cells.map((cell) => [addressOf(cell), cell.content]));
  const unsaved = whenSaved.kept.filter(({ cell }) => saved.get(addressOf(cell)) !== cell.content);
  const sinceSave = await readStructureChanges(transaction, sheet.id, {
    after: version,
    upTo: sheet.version,
  });
  const now = carryCells(unsaved.map(withoutContent), sinceSave);
  const carried = { kept: now.kept, lost: [...whenSaved.lost, ...now.lost] };
  const rows = await readRows(transaction, sheet.id, rowsOf(carried));
  const applied = applyChange(rows, changeOf(carried.kept), { baseVersion, version });

  const rejectedCount = applied.rejected.length + carried.lost.length;
  const isSameRequest =
    applied.accepted.length === 0 &&
    whenSaved.kept.length - unsaved.length === change.cells.length &&
    !(allOrNothing && rejectedCount > 0);
  if (!isSameRequest) throw invalid('operationId');

  const rejected = await describeRejected(transaction, sheet.id, rows, carried, applied.rejected);
  return { result: { version, rejected }, accepted: { version, operationId, change } };
}

function refuseUnknownVersions(
  { baseVersion, addressedAt, change }: OperationRequest,
  latest: number,
): void {
  if (baseVersion > latest) throw invalid('baseVersion');
  if (addressedAt > latest) throw invalid('addressedAt');
  const unknown = change.cells.findIndex((cell) => (cell.baseVersion ?? 0) > latest);
  if (unknown !== -1) throw invalid(`change.cells.${unknown}.baseVersion`);
}

function asSent(cells: RequestedCell[]): CarriedCell[] {
  return cells.map((cell) => ({ sent: cell, cell }));
}

function withoutContent({ sent, cell }: CarriedCell): CarriedCell {
  return { sent, cell: { ...cell, content: '' } };
}

function changeOf(cells: CarriedCell[]): { type: 'SET_CONTENT'; cells: RequestedCell[] } {
  return { type: 'SET_CONTENT', cells: cells.map(({ cell }) => cell) };
}

export function rowsOf({ kept, lost }: CarriedCells): number[] {
  return [...kept, ...lost].map(({ cell }) => cell.row);
}

export async function describeRejected(
  transaction: Prisma.TransactionClient,
  sheetId: string,
  rows: SheetRows,
  { kept, lost }: CarriedCells,
  rejected: RejectedCell[],
): Promise<Rejection[]> {
  if (lost.length === 0 && rejected.length === 0) return [];
  const authorAt = await readAuthors(transaction, sheetId, [
    ...lost.map(({ lostAt }) => lostAt),
    ...rejected.map(({ contentVersion }) => contentVersion),
  ]);
  const sentAs = new Map(kept.map(({ sent, cell }) => [addressOf(cell), sent]));

  const describeLost = ({ sent, cell, reason, lostAt }: LostCell): Rejection => {
    const changedBy = authorAt(lostAt).name;
    const { row, column } = sent;
    if (reason !== 'TOO_LONG') return { row, column, content: '', changedBy, reason };
    const content = rows.get(cell.row)?.[cell.column]?.content ?? '';
    return { row, column, content, changedBy };
  };
  const describeConflict = (conflict: RejectedCell): Rejection => {
    const { row, column } = sentAs.get(addressOf(conflict)) ?? conflict;
    return {
      row,
      column,
      content: conflict.content,
      changedBy: authorAt(conflict.contentVersion).name,
    };
  };
  return [...lost.map(describeLost), ...rejected.map(describeConflict)];
}

function addressOf({ row, column }: { row: number; column: number }): string {
  return `${row}:${column}`;
}
