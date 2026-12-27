import { isDeepStrictEqual } from 'node:util';
import type {
  LoggedOperation,
  OperationRequest,
  RequestedChange,
  SheetChange,
} from '@gridly/shared/contracts';
import { applyChange, cellKey, grownRowCount, type AppliedChange } from '@gridly/shared/document';
import type { Prisma } from '#generated/prisma/client.js';
import {
  asSent,
  carryCells,
  carryFormats,
  type CarriedCell,
  type CarriedCells,
  type CarriedFormats,
} from './carry-cells.js';
import { describeRejected, rejectionCount, type CarriedChange } from './describe-rejected.js';
import { refuseOverfilling } from './filled-cells.js';
import {
  invalid,
  logOperation,
  lookOf,
  readChangesToCarry,
  readStructureChanges,
  type LockedSheet,
  type Outcome,
} from './operation-log.js';
import { readRows, writeRows } from './sheet-rows.js';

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
  const { operationId, baseVersion, addressedAt, allOrNothing, change } = request;
  refuseUnknownVersions(request, sheet.version);

  const later = await readChangesToCarry(transaction, sheet.id, {
    after: addressedAt,
    upTo: sheet.version,
  });
  const carried = {
    contents: carryCells(asSent(change.cells), later),
    formats: carryFormats(asSent(change.formats ?? []), later),
  };
  const rows = await readRows(transaction, sheet.id, rowsOf(carried));
  const version = sheet.version + 1;
  const applied = applyChange(rows, changeOf(carried), { baseVersion, version, allOrNothing });
  const rejections = await describeRejected(transaction, sheet.id, rows, carried, applied);

  const isRefusedWhole = allOrNothing === true && rejectionCount(rejections) > 0;
  if (isRefusedWhole || acceptedCount(applied) === 0) {
    return { result: { version: sheet.version, ...rejections } };
  }

  const accepted = await logCells(transaction, sheet, { operationId, userId: authorId }, applied);
  return { result: { version, ...rejections }, accepted };
}

export async function logCells(
  transaction: Prisma.TransactionClient,
  sheet: LockedSheet,
  { operationId, userId, undoes }: { operationId: string; userId: string; undoes?: number },
  { changedRows, accepted, acceptedFormats, previous, previousFormats }: AppliedChange,
): Promise<LoggedOperation> {
  const rowCount = grownRowCount(sheet.rowCount, changedRows.keys());
  await refuseOverfilling(transaction, sheet.id, rowCount, { accepted, previous });
  await writeRows(transaction, sheet.id, changedRows);
  return logOperation(transaction, sheet.id, {
    version: sheet.version + 1,
    operationId,
    authorId: userId,
    change: {
      type: 'SET_CONTENT',
      cells: accepted,
      ...(acceptedFormats.length > 0 && { formats: acceptedFormats }),
      ...(undoes === undefined ? {} : { undoes }),
    },
    previous,
    previousLook: lookOf(previousFormats),
    rowCount,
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
  const sinceSave = await readStructureChanges(transaction, sheet.id, {
    after: version,
    upTo: sheet.version,
  });

  const contentsThen = carryCells(asSent(request.change.cells), beforeSave);
  const savedContents = new Map(change.cells.map((cell) => [cellKey(cell), cell.content]));
  const unsavedContents = contentsThen.kept.filter(
    ({ cell }) => savedContents.get(cellKey(cell)) !== cell.content,
  );
  const contentsNow = carryCells(unsavedContents.map(withoutContent), sinceSave);

  const formatsThen = carryFormats(asSent(request.change.formats ?? []), beforeSave);
  const savedFormats = new Map(change.formats?.map((cell) => [cellKey(cell), cell.format]));
  const unsavedFormats = formatsThen.kept.filter(
    ({ cell }) => !isDeepStrictEqual(savedFormats.get(cellKey(cell)), cell.format),
  );
  const formatsNow = carryFormats(unsavedFormats, sinceSave);

  const carried: CarriedChange = {
    contents: { kept: contentsNow.kept, lost: [...contentsThen.lost, ...contentsNow.lost] },
    formats: { kept: formatsNow.kept, lost: [...formatsThen.lost, ...formatsNow.lost] },
  };
  const rows = await readRows(transaction, sheet.id, rowsOf(carried));
  const applied = applyChange(rows, changeOf(carried), { baseVersion, version });
  const rejections = await describeRejected(transaction, sheet.id, rows, carried, applied);

  const isSameRequest =
    acceptedCount(applied) === 0 &&
    contentsThen.kept.length - unsavedContents.length === savedContents.size &&
    formatsThen.kept.length - unsavedFormats.length === savedFormats.size &&
    !(allOrNothing && rejectionCount(rejections) > 0);
  if (!isSameRequest) throw invalid('operationId');
  return { result: { version, ...rejections }, accepted: { version, operationId, change } };
}

function refuseUnknownVersions(
  { baseVersion, addressedAt, change }: OperationRequest,
  latest: number,
): void {
  if (baseVersion > latest) throw invalid('baseVersion');
  if (addressedAt > latest) throw invalid('addressedAt');
  for (const list of ['cells', 'formats'] as const) {
    const unknown = change[list]?.findIndex((cell) => (cell.baseVersion ?? 0) > latest) ?? -1;
    if (unknown !== -1) throw invalid(`change.${list}.${unknown}.baseVersion`);
  }
}

function withoutContent({ sent, cell }: CarriedCell): CarriedCell {
  return { sent, cell: { ...cell, content: '' } };
}

function changeOf({ contents, formats }: CarriedChange): RequestedChange {
  return {
    type: 'SET_CONTENT',
    cells: contents.kept.map(({ cell }) => cell),
    formats: formats.kept.map(({ cell }) => cell),
  };
}

export function acceptedCount({ accepted, acceptedFormats }: AppliedChange): number {
  return accepted.length + acceptedFormats.length;
}

export function rowsOf({ contents, formats }: CarriedChange): number[] {
  return [...rowsIn(contents), ...rowsIn(formats)];
}

function rowsIn({ kept, lost }: CarriedCells | CarriedFormats): number[] {
  return [...kept, ...lost].map(({ cell }) => cell.row);
}
