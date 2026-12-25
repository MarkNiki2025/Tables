import { MAX_ROW_COUNT } from './limits.js';

export const ROW_GROWTH_STEP = 1_000;

export function grownRowCount(rowCount: number, rows: Iterable<number>): number {
  let lastRow = rowCount - 1;
  for (const row of rows) lastRow = Math.max(lastRow, row);
  if (lastRow < rowCount) return rowCount;
  return Math.min(Math.ceil((lastRow + 1) / ROW_GROWTH_STEP) * ROW_GROWTH_STEP, MAX_ROW_COUNT);
}

export function nextRowCount(rowCount: number): number {
  return Math.min(rowCount + ROW_GROWTH_STEP, MAX_ROW_COUNT);
}
