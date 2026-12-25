import type { StructureChange } from '@gridly/shared/contracts';
import { axisOf, linesAfter } from '@gridly/shared/document';
import type { CellRange } from './selection';

export function rangeAfter(change: StructureChange, range: CellRange): CellRange | null {
  if (axisOf(change) === 'row') {
    const rows = linesAfter(change, { first: range.top, last: range.bottom });
    return rows && { ...range, top: rows.first, bottom: rows.last };
  }
  const columns = linesAfter(change, { first: range.left, last: range.right });
  return columns && { ...range, left: columns.first, right: columns.last };
}
