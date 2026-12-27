import { isDeepStrictEqual } from 'node:util';
import type { CellContent, FormattedCell, LoggedOperation } from '@gridly/shared/contracts';
import {
  cellAt,
  cellKey,
  EMPTY_CELL,
  withFormat,
  type RowCells,
  type SheetState,
  type StoredCellContent,
} from '@gridly/shared/document';
import type { Prisma } from '#generated/prisma/client.js';
import { refuseAboveLimit } from './filled-cells.js';
import {
  invalid,
  logOperation,
  lookOf,
  readOtherAuthors,
  readStructureLog,
  type LockedSheet,
  type Outcome,
} from './operation-log.js';
import type { RebuiltVersion } from './rebuild-version.js';
import { readAllRows, writeManyRows } from './sheet-rows.js';
import { changedMeanwhile } from './structure-operation.js';

const ROWS_PER_BATCH = 5_000;

interface Restoration {
  operationId: string;
  userId: string;
  undoes?: number;
}

interface Difference {
  changedRows: Map<number, RowCells>;
  previous: CellContent[];
  previousFormats: FormattedCell[];
}

export async function saveRestore(
  transaction: Prisma.TransactionClient,
  sheet: LockedSheet,
  { operationId, userId, undoes }: Restoration,
  { version: restored, state }: RebuiltVersion,
): Promise<Outcome> {
  if (undoes !== undefined) {
    const range = { after: undoes, upTo: sheet.version };
    const others = await readOtherAuthors(transaction, sheet.id, userId, range);
    if (others.length > 0) {
      const refusal = changedMeanwhile(others);
      return { result: { version: sheet.version, rejected: [], refusal } };
    }
  }

  const version = sheet.version + 1;
  const rows = await readAllRows(transaction, sheet.id);
  const { changedRows, previous, previousFormats } = differenceFrom(rows, state, version);
  const hasOtherWidths = !isDeepStrictEqual(sheet.columnWidths, state.columnWidths);
  if (changedRows.size === 0 && !hasOtherWidths) {
    return { result: { version: sheet.version, rejected: [] } };
  }

  const filled = countFilledIn(rows);
  refuseAboveLimit(filled, state.cells.size - filled);

  const moved = await readStructureLog(
    transaction,
    sheet.id,
    { after: restored, upTo: sheet.version },
    1,
  );
  await writeInBatches(transaction, sheet.id, changedRows);
  const accepted = await logOperation(transaction, sheet.id, {
    version,
    operationId,
    authorId: userId,
    change: {
      type: 'RESTORE',
      version: restored,
      rowCount: state.rowCount,
      previousRowCount: sheet.rowCount,
      movesLines: moved.length > 0,
      ...(undoes === undefined ? {} : { undoes }),
    },
    rowCount: state.rowCount,
    columnWidths: state.columnWidths,
    previous,
    previousLook: lookOf(previousFormats, hasOtherWidths ? sheet.columnWidths : undefined),
  });
  return { result: { version, rejected: [] }, accepted };
}

export function repeatRestore(version: number, saved: LoggedOperation): Outcome {
  const { change } = saved;
  const isSameRequest =
    change.type === 'RESTORE' && change.version === version && change.undoes === undefined;
  if (!isSameRequest) throw invalid('operationId');
  return { result: { version: saved.version, rejected: [] }, accepted: saved };
}

function differenceFrom(
  rows: Map<number, RowCells>,
  { cells, formats }: SheetState,
  version: number,
): Difference {
  const difference: Difference = { changedRows: new Map(), previous: [], previousFormats: [] };
  const rowAt = (row: number) => difference.changedRows.get(row) ?? rows.get(row) ?? {};
  const write = (row: number, column: number, cell: StoredCellContent) => {
    const changed = difference.changedRows.get(row) ?? { ...rows.get(row) };
    changed[column] = cell;
    difference.changedRows.set(row, changed);
  };

  for (const key of new Set([...storedKeys(rows), ...cells.keys(), ...formats.keys()])) {
    const { row, column } = cellAt(key);
    const current = rowAt(row)[column] ?? EMPTY_CELL;
    const content = cells.get(key) ?? '';
    if (content !== current.content) {
      write(row, column, { ...current, content, contentVersion: version });
      difference.previous.push({ row, column, content: current.content });
    }
    const format = formats.get(key) ?? null;
    const currentFormat = current.format ?? null;
    if (!isDeepStrictEqual(format, currentFormat)) {
      write(row, column, withFormat(rowAt(row)[column] ?? EMPTY_CELL, format, version));
      difference.previousFormats.push({ row, column, format: currentFormat });
    }
  }
  return difference;
}

function countFilledIn(rows: Map<number, RowCells>): number {
  let count = 0;
  for (const cells of rows.values()) {
    for (const { content } of Object.values(cells)) if (content !== '') count += 1;
  }
  return count;
}

function* storedKeys(rows: Map<number, RowCells>): Generator<number> {
  for (const [row, cells] of rows) {
    for (const column of Object.keys(cells)) yield cellKey({ row, column: Number(column) });
  }
}

async function writeInBatches(
  transaction: Prisma.TransactionClient,
  sheetId: string,
  rows: Map<number, RowCells>,
): Promise<void> {
  const written = [...rows].map(([position, cells]) => ({ position, cells }));
  for (let from = 0; from < written.length; from += ROWS_PER_BATCH) {
    await writeManyRows(transaction, sheetId, written.slice(from, from + ROWS_PER_BATCH));
  }
}
