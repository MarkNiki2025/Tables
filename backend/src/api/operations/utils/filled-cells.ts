import type { CellContent } from '@gridly/shared/contracts';
import { COLUMN_COUNT, FILLED_CELLS_MAX, type AppliedChange } from '@gridly/shared/document';
import type { Prisma } from '#generated/prisma/client.js';
import { ApiException } from '#common/filters/api.exception.js';
import { countFilledCells } from './sheet-rows.js';

export async function refuseOverfilling(
  transaction: Prisma.TransactionClient,
  sheetId: string,
  rowCount: number,
  { accepted, previous }: Pick<AppliedChange, 'accepted' | 'previous'>,
): Promise<void> {
  const added = filledIn(accepted) - filledIn(previous);
  if (added <= 0 || rowCount * COLUMN_COUNT <= FILLED_CELLS_MAX) return;
  refuseAboveLimit(await countFilledCells(transaction, sheetId), added);
}

export function refuseAboveLimit(filled: number, added: number): void {
  if (added > 0 && filled + added > FILLED_CELLS_MAX)
    throw new ApiException({ code: 'SHEET_FULL' });
}

function filledIn(cells: CellContent[]): number {
  return cells.filter(({ content }) => content !== '').length;
}
