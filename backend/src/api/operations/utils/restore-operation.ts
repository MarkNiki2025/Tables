import type { CellContent, LoggedOperation } from '@gridly/shared/contracts';
import { cellAt, cellKey, type RowCells, type SheetState } from '@gridly/shared/document';
import type { Prisma } from '#generated/prisma/client.js';
import {
  invalid,
  logOperation,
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
  const { changedRows, previous } = differenceFrom(rows, state, version);
  if (previous.length === 0) return { result: { version: sheet.version, rejected: [] } };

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
    previous,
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
  { cells }: SheetState,
  version: number,
): Difference {
  const difference: Difference = { changedRows: new Map(), previous: [] };
  const replace = (key: number, content: string, replaced: string) => {
    const { row, column } = cellAt(key);
    const changed = difference.changedRows.get(row) ?? { ...rows.get(row) };
    changed[column] = { content, contentVersion: version };
    difference.changedRows.set(row, changed);
    difference.previous.push({ row, column, content: replaced });
  };

  for (const [row, current] of rows) {
    for (const [column, { content }] of Object.entries(current)) {
      const key = cellKey({ row, column: Number(column) });
      if (content !== '' && !cells.has(key)) replace(key, '', content);
    }
  }
  for (const [key, content] of cells) {
    const { row, column } = cellAt(key);
    const current = rows.get(row)?.[column]?.content ?? '';
    if (current !== content) replace(key, content, current);
  }
  return difference;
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
