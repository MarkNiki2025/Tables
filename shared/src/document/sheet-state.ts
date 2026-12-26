import type { CellContent, CellPosition } from '../contracts/cell.js';
import type { LoggedOperation } from '../contracts/operation.js';
import type { StructureChange } from '../contracts/structure.js';
import { followStructureChange } from '../formula/move-references.js';
import { COLUMN_COUNT } from './limits.js';
import { rowCountAfter } from './row-count.js';
import { positionAfter, reverseOf } from './structure-change.js';

const CELLS_PER_PAUSE = 5_000;

export interface SheetState {
  rowCount: number;
  cells: Map<number, string>;
}

export interface SavedStep {
  change: LoggedOperation['change'];
  previous: CellContent[];
}

export function cellKey({ row, column }: CellPosition): number {
  return row * COLUMN_COUNT + column;
}

export function cellAt(key: number): CellPosition {
  return { row: Math.floor(key / COLUMN_COUNT), column: key % COLUMN_COUNT };
}

export function* stepBack(
  state: SheetState,
  { change, previous }: SavedStep,
): Generator<undefined, SheetState> {
  if (change.type === 'SET_CONTENT') return withContents(state, previous);
  if (change.type === 'RESTORE') {
    return withContents({ ...state, rowCount: change.previousRowCount }, previous);
  }
  return withContents(yield* withLinesMoved(state, reverseOf(change)), previous);
}

export function* withLinesMoved(
  { rowCount, cells }: SheetState,
  change: StructureChange,
): Generator<undefined, SheetState> {
  const moved = new Map<number, string>();
  let visited = 0;
  for (const [key, content] of cells) {
    const position = positionAfter(change, cellAt(key));
    if (position) moved.set(cellKey(position), followStructureChange(content, change));
    visited++;
    if (visited % CELLS_PER_PAUSE === 0) yield;
  }
  return { rowCount: rowCountAfter(change, rowCount), cells: moved };
}

function withContents(state: SheetState, contents: CellContent[]): SheetState {
  for (const { row, column, content } of contents) {
    if (content === '') state.cells.delete(cellKey({ row, column }));
    else state.cells.set(cellKey({ row, column }), content);
  }
  return state;
}
