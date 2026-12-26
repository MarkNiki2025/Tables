import { randomUUID } from 'node:crypto';
import { grownRowCount, ROW_GROWTH_STEP, type RowCells } from '@gridly/shared/document';
import type { CsvRow } from '@gridly/shared/csv';
import type { Prisma } from '#generated/prisma/client.js';
import { logOperation } from './operation-log.js';
import { writeManyRows } from './sheet-rows.js';

const FIRST_VERSION = 1;
const ROWS_PER_BATCH = 1_000;

export interface ImportedSheet {
  name: string;
  fileName: string;
  rows: CsvRow[];
  cellCount: number;
}

export async function saveImport(
  transaction: Prisma.TransactionClient,
  userId: string,
  { name, fileName, rows, cellCount }: ImportedSheet,
  signal: AbortSignal,
): Promise<string> {
  const { id } = await transaction.sheet.create({
    data: { name, members: { create: { userId, role: 'OWNER' } } },
    select: { id: true },
  });
  for (let from = 0; from < rows.length; from += ROWS_PER_BATCH) {
    signal.throwIfAborted();
    const batch = rows.slice(from, from + ROWS_PER_BATCH);
    await writeManyRows(
      transaction,
      id,
      batch.map(({ row, contents }) => ({ position: row, cells: toCells(contents) })),
    );
  }
  const rowCount = grownRowCount(ROW_GROWTH_STEP, [rows.at(-1)?.row ?? 0]);
  await logOperation(transaction, id, {
    version: FIRST_VERSION,
    operationId: randomUUID(),
    authorId: userId,
    change: { type: 'IMPORT', fileName, rowCount, cellCount },
    rowCount,
    previous: [],
  });
  return id;
}

function toCells(contents: string[]): RowCells {
  const cells: RowCells = {};
  for (const [column, content] of contents.entries()) {
    if (content !== '') cells[column] = { content, contentVersion: FIRST_VERSION };
  }
  return cells;
}
