import type { CellFormat } from '@gridly/shared/contracts';
import { CHANGED_CELLS_MAX } from '@gridly/shared/document';
import type { FormatEdit } from '@/sheet/store/openSheet';
import type { CellRange } from './selection';

export type FormatAt = (row: number, column: number) => CellFormat | null;

function withValue<Key extends keyof CellFormat>(
  format: CellFormat | null,
  key: Key,
  value: CellFormat[Key],
): CellFormat | null {
  const changed: CellFormat = { ...format, [key]: value };
  if (value === undefined) delete changed[key];
  return Object.keys(changed).length === 0 ? null : changed;
}

export function formattedRange<Key extends keyof CellFormat>(
  { top, left, bottom, right }: CellRange,
  formatAt: FormatAt,
  key: Key,
  value: CellFormat[Key],
): FormatEdit[] | 'TOO_MANY_CELLS' {
  if ((bottom - top + 1) * (right - left + 1) > CHANGED_CELLS_MAX) return 'TOO_MANY_CELLS';
  const edits: FormatEdit[] = [];
  for (let row = top; row <= bottom; row++) {
    for (let column = left; column <= right; column++) {
      const format = formatAt(row, column);
      if (format?.[key] === value) continue;
      edits.push({ row, column, format: withValue(format, key, value) });
    }
  }
  return edits;
}
