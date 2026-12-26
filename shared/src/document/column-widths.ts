import type { ColumnWidths } from '../contracts/format.js';
import type { StructureChange } from '../contracts/structure.js';
import { positionAfter } from './structure-change.js';

export function widthsAfter(widths: ColumnWidths, change: StructureChange): ColumnWidths {
  if (change.type === 'INSERT_ROWS' || change.type === 'DELETE_ROWS') return widths;
  const moved: ColumnWidths = {};
  for (const [column, width] of Object.entries(widths)) {
    const position = positionAfter(change, { row: 0, column: Number(column) });
    if (position) moved[position.column] = width;
  }
  return moved;
}

export function withColumnWidth(
  widths: ColumnWidths,
  column: number,
  width: number | null,
): ColumnWidths {
  const others = Object.entries(widths).filter(([each]) => Number(each) !== column);
  return Object.fromEntries(width === null ? others : [...others, [column, width]]);
}
