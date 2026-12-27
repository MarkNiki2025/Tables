import type { CellFormat, FormattedCell } from '@gridly/shared/contracts';
import { CHANGED_CELLS_MAX } from '@gridly/shared/document';
import { keyOf } from '@entities/sheet/cell/address';
import type { FormatEdit } from '@entities/sheet/store/openSheet';
import { contains, type CellPosition, type CellRange } from './selection';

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

function sameFormat(one: CellFormat | null, other: CellFormat | null): boolean {
  const keys = Object.keys({ ...one, ...other }) as (keyof CellFormat)[];
  return keys.every((key) => one?.[key] === other?.[key]);
}

const wrap = (value: number, length: number) => ((value % length) + length) % length;

export function repeatedFormats(
  area: CellRange,
  anchor: CellPosition,
  size: { height: number; width: number },
  sourceAt: FormatAt,
  formatAt: FormatAt,
): FormatEdit[] {
  const edits: FormatEdit[] = [];
  for (let row = area.top; row <= area.bottom; row++) {
    for (let column = area.left; column <= area.right; column++) {
      const format = sourceAt(
        wrap(row - anchor.row, size.height),
        wrap(column - anchor.column, size.width),
      );
      if (!sameFormat(format, formatAt(row, column))) edits.push({ row, column, format });
    }
  }
  return edits;
}

export function movedFormats(
  source: CellRange,
  to: CellPosition,
  formatted: FormattedCell[],
  formatAt: FormatAt,
): FormatEdit[] {
  const offset = { rows: to.row - source.top, columns: to.column - source.left };
  const area = {
    top: to.row,
    left: to.column,
    bottom: source.bottom + offset.rows,
    right: source.right + offset.columns,
  };
  const written = new Map<string, FormatEdit>();
  const write = (row: number, column: number, format: CellFormat | null) =>
    written.set(keyOf(row, column), { row, column, format });

  for (const { row, column, format } of formatted) {
    if (contains(source, row, column)) write(row + offset.rows, column + offset.columns, format);
  }
  for (const { row, column } of formatted) {
    const isTouched = contains(source, row, column) || contains(area, row, column);
    if (isTouched && !written.has(keyOf(row, column))) write(row, column, null);
  }
  return [...written.values()].filter(
    ({ row, column, format }) => !sameFormat(format, formatAt(row, column)),
  );
}
