import { isError, toNumber } from '@gridly/shared/calc';
import { shiftReferences } from '@gridly/shared/formula';
import type { CellEdit } from '@entities/sheet/store/openSheet';
import type { CellPosition, CellRange } from './selection';

type ContentAt = (row: number, column: number) => string;

export function fillArea(source: CellRange, over: CellPosition): CellRange | null {
  const down = over.row - source.bottom;
  const up = source.top - over.row;
  const right = over.column - source.right;
  const left = source.left - over.column;
  const distance = Math.max(down, up, right, left);
  if (distance <= 0) return null;
  if (distance === down) return { ...source, top: source.bottom + 1, bottom: over.row };
  if (distance === up) return { ...source, top: over.row, bottom: source.top - 1 };
  if (distance === right) return { ...source, left: source.right + 1, right: over.column };
  return { ...source, left: over.column, right: source.left - 1 };
}

function seriesOf(contents: string[]): ((index: number) => string) | null {
  if (contents.length < 2) return null;
  const numbers: number[] = [];
  let decimals = 0;
  for (const content of contents) {
    const value = toNumber(content);
    if (content === '' || isError(value)) return null;
    const [, fraction = ''] = String(value).split('.');
    if (String(value).includes('e')) return null;
    decimals = Math.max(decimals, fraction.length);
    numbers.push(value);
  }
  const scale = 10 ** decimals;
  const units = numbers.map((value) => Math.round(value * scale));
  if (!units.every(Number.isSafeInteger)) return null;
  const [first = 0, second = 0] = units;
  const step = second - first;
  if (units.some((unit, index) => unit !== first + index * step)) return null;
  return (index) => String((first + index * step) / scale);
}

export function fillCells(source: CellRange, area: CellRange, read: ContentAt): CellEdit[] {
  const isVertical = area.top > source.bottom || area.bottom < source.top;
  const [firstLine, lastLine] = isVertical ? [area.left, area.right] : [area.top, area.bottom];
  const [from, to] = isVertical ? [area.top, area.bottom] : [area.left, area.right];
  const [start, end] = isVertical ? [source.top, source.bottom] : [source.left, source.right];
  const length = end - start + 1;
  const cellAt = (line: number, position: number) =>
    isVertical ? { row: position, column: line } : { row: line, column: position };

  const cells: CellEdit[] = [];
  for (let line = firstLine; line <= lastLine; line++) {
    const contents = Array.from({ length }, (_, index) => {
      const { row, column } = cellAt(line, start + index);
      return read(row, column);
    });
    const series = seriesOf(contents);
    for (let position = from; position <= to; position++) {
      const index = (((position - start) % length) + length) % length;
      const copied = contents[index] ?? '';
      const moved = position - (start + index);
      const offset = isVertical ? { rows: moved, columns: 0 } : { rows: 0, columns: moved };
      const content = series
        ? series(position - start)
        : copied.startsWith('=')
          ? shiftReferences(copied, offset)
          : copied;
      const cell = cellAt(line, position);
      if (content === '' && read(cell.row, cell.column) === '') continue;
      cells.push({ ...cell, content });
    }
  }
  return cells;
}
