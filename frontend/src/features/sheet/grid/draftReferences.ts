import { columnName, type CellRange as ReferenceRange } from '@gridly/shared/formula';
import { cellAddress } from '@entities/sheet/cell/address';
import type { TextSpan } from './cellEditor';
import type { CellRange } from './selection';

export const REFERENCE_COLOR_COUNT = 6;

export interface ColoredReference extends TextSpan {
  range: ReferenceRange;
  color: number;
}

export function colorReferences(
  references: (TextSpan & { range: ReferenceRange })[],
): ColoredReference[] {
  const colors = new Map<string, number>();
  return references.map((reference) => {
    const { from, to } = reference.range;
    const key = `${columnName(from.column)}${from.row}:${columnName(to.column)}${to.row}`;
    const color = colors.get(key) ?? colors.size % REFERENCE_COLOR_COUNT;
    colors.set(key, color);
    return { ...reference, color };
  });
}

export function referenceMarksAt(
  references: ColoredReference[],
  row: number,
  column: number,
): string {
  const marks: string[] = [];
  for (const { range, color } of references) {
    const { from, to } = range;
    if (row < from.row || row > to.row || column < from.column || column > to.column) continue;
    const edges = [
      row === from.row ? 't' : '',
      column === to.column ? 'r' : '',
      row === to.row ? 'b' : '',
      column === from.column ? 'l' : '',
    ].join('');
    if (edges !== '') marks.push(`${color}:${edges}`);
  }
  return marks.join(' ');
}

export function referenceText({ top, left, bottom, right }: CellRange): string {
  const first = cellAddress(top, left);
  return top === bottom && left === right ? first : `${first}:${cellAddress(bottom, right)}`;
}

export function replaceSpan(text: string, { start, end }: TextSpan, replacement: string): string {
  return text.slice(0, start) + replacement + text.slice(end);
}
