import { COLUMN_COUNT, MAX_ROW_COUNT } from '@gridly/shared/document';
import { followMovedCells, shiftReferences } from '@gridly/shared/formula';
import { keyOf } from '@entities/sheet/cell/address';
import type { CellEdit } from '@entities/sheet/store/openSheet';
import { contains, type CellPosition, type CellRange } from './selection';

export type PasteRefusal = 'PAST_LAST_COLUMN' | 'PAST_LAST_ROW';

export interface FilledCell extends CellPosition {
  content: string;
}

export interface Pasted {
  cells: CellEdit[];
  area: CellRange;
}

type ContentAt = (row: number, column: number) => string;

const isFormula = (content: string) => content.startsWith('=');

export function copiedRange(range: CellRange, filled: Iterable<CellPosition>): CellRange {
  let bottom = range.top;
  let right = range.left;
  for (const { row, column } of filled) {
    if (!contains(range, row, column)) continue;
    bottom = Math.max(bottom, row);
    right = Math.max(right, column);
  }
  return { ...range, bottom, right };
}

export function readBlock<Value>(
  range: CellRange,
  read: (row: number, column: number) => Value,
): Value[][] {
  const rows: Value[][] = [];
  for (let row = range.top; row <= range.bottom; row++) {
    const cells: Value[] = [];
    for (let column = range.left; column <= range.right; column++) cells.push(read(row, column));
    rows.push(cells);
  }
  return rows;
}

function refusalFor(area: CellRange): PasteRefusal | null {
  if (area.right >= COLUMN_COUNT) return 'PAST_LAST_COLUMN';
  if (area.bottom >= MAX_ROW_COUNT) return 'PAST_LAST_ROW';
  return null;
}

function pastedArea(height: number, width: number, target: CellRange): CellRange {
  const targetHeight = target.bottom - target.top + 1;
  const targetWidth = target.right - target.left + 1;
  const fills = height === 1 && width === 1;
  const repeats = targetHeight % height === 0 && targetWidth % width === 0;
  if (fills || repeats) return target;
  return {
    top: target.top,
    left: target.left,
    bottom: target.top + height - 1,
    right: target.left + width - 1,
  };
}

export function pastedCells(
  block: string[][],
  origin: CellPosition | null,
  target: CellRange,
  current: ContentAt,
): Pasted | PasteRefusal {
  const height = block.length;
  let width = 1;
  for (const row of block) width = Math.max(width, row.length);
  const area = pastedArea(height, width, target);
  const refusal = refusalFor(area);
  if (refusal) return refusal;

  const cells: CellEdit[] = [];
  for (let row = area.top; row <= area.bottom; row++) {
    for (let column = area.left; column <= area.right; column++) {
      const blockRow = (row - area.top) % height;
      const blockColumn = (column - area.left) % width;
      const copied = block[blockRow]?.[blockColumn] ?? '';
      const content =
        origin && isFormula(copied)
          ? shiftReferences(copied, {
              rows: row - (origin.row + blockRow),
              columns: column - (origin.column + blockColumn),
            })
          : copied;
      if (content === '' && current(row, column) === '') continue;
      cells.push({ row, column, content });
    }
  }
  return { cells, area };
}

export function movedCells(
  source: CellRange,
  to: CellPosition,
  filled: FilledCell[],
): Pasted | PasteRefusal {
  const offset = { rows: to.row - source.top, columns: to.column - source.left };
  const area = {
    top: to.row,
    left: to.column,
    bottom: source.bottom + offset.rows,
    right: source.right + offset.columns,
  };
  const refusal = refusalFor(area);
  if (refusal) return refusal;

  const block = {
    from: { row: source.top, column: source.left },
    to: { row: source.bottom, column: source.right },
  };
  const follow = (content: string) =>
    isFormula(content) ? followMovedCells(content, block, offset) : content;
  const written = new Map<string, CellEdit>();
  const write = (row: number, column: number, content: string) =>
    written.set(keyOf(row, column), { row, column, content });

  for (const { row, column, content } of filled) {
    if (contains(source, row, column)) {
      write(row + offset.rows, column + offset.columns, follow(content));
    }
  }
  for (const { row, column, content } of filled) {
    const inSource = contains(source, row, column);
    const inTarget = contains(area, row, column);
    if ((inSource || inTarget) && !written.has(keyOf(row, column))) write(row, column, '');
    if (inSource || inTarget) continue;
    const followed = follow(content);
    if (followed !== content) write(row, column, followed);
  }
  return { cells: [...written.values()], area };
}
