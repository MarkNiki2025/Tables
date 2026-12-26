import type { CellContent, StructureChange, StructureRefusal } from '@gridly/shared/contracts';
import { CONTENT_MAX_LENGTH, positionAfter, reverseOf } from '@gridly/shared/document';
import { followStructureChange } from '@gridly/shared/formula';
import type { Prisma } from '#generated/prisma/client.js';
import { readFormulaRows, updateRows, type StoredRow } from './sheet-rows.js';

const FORMULA_ROWS_PER_BATCH = 500;

export class StructureRefusedError extends Error {
  constructor(readonly refusal: StructureRefusal) {
    super(refusal.code);
  }
}

export async function followFormulas(
  transaction: Prisma.TransactionClient,
  sheetId: string,
  change: StructureChange,
): Promise<CellContent[]> {
  const notRestorable: CellContent[] = [];
  let lastPosition = -1;
  for (;;) {
    const rows = await readFormulaRows(transaction, sheetId, lastPosition, FORMULA_ROWS_PER_BATCH);
    const changedRows = rows.filter((row) => followInRow(row, change, notRestorable));
    await updateRows(transaction, sheetId, changedRows);
    const last = rows.at(-1);
    if (!last || rows.length < FORMULA_ROWS_PER_BATCH) return notRestorable;
    lastPosition = last.position;
  }
}

function followInRow(
  { position: row, cells }: StoredRow,
  change: StructureChange,
  notRestorable: CellContent[],
): boolean {
  const reverse = reverseOf(change);
  let isChanged = false;
  for (const [key, cell] of Object.entries(cells)) {
    const { content } = cell;
    const column = Number(key);
    if (!content.startsWith('=') || !positionAfter(change, { row, column })) continue;

    const followed = followStructureChange(content, change);
    if (followStructureChange(followed, reverse) !== content) {
      notRestorable.push({ row, column, content });
    }
    if (followed === content) continue;
    if (followed.length > CONTENT_MAX_LENGTH) {
      throw new StructureRefusedError({ code: 'FORMULA_TOO_LONG', row, column });
    }
    cell.content = followed;
    isChanged = true;
  }
  return isChanged;
}
