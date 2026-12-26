import type { CellContent, CellPosition } from '../contracts/cell.js';
import type { CellFormat, ColumnWidths, FormattedCell, SheetLook } from '../contracts/format.js';
import type { LoggedOperation } from '../contracts/operation.js';
import type { StructureChange } from '../contracts/structure.js';
import { followStructureChange } from '../formula/move-references.js';
import { widthsAfter } from './column-widths.js';
import { COLUMN_COUNT } from './limits.js';
import { ROW_GROWTH_STEP, rowCountAfter } from './row-count.js';
import { positionAfter, reverseOf } from './structure-change.js';

const CELLS_PER_PAUSE = 5_000;

export interface SheetState {
  rowCount: number;
  cells: Map<number, string>;
  formats: Map<number, CellFormat>;
  columnWidths: ColumnWidths;
}

export interface SavedStep {
  change: LoggedOperation['change'];
  previous: CellContent[];
  previousLook?: SheetLook | undefined;
}

export function cellKey({ row, column }: CellPosition): number {
  return row * COLUMN_COUNT + column;
}

export function cellAt(key: number): CellPosition {
  return { row: Math.floor(key / COLUMN_COUNT), column: key % COLUMN_COUNT };
}

export function* stepBack(
  state: SheetState,
  { change, previous, previousLook }: SavedStep,
): Generator<undefined, SheetState> {
  const before = withContents(yield* withLinesBefore(state, change), previous);
  if (!previousLook) return before;
  const { formats, columnWidths = before.columnWidths } = previousLook;
  return { ...withFormats(before, formats), columnWidths };
}

export function* withLinesMoved(
  { rowCount, cells, formats, columnWidths }: SheetState,
  change: StructureChange,
): Generator<undefined, SheetState> {
  return {
    rowCount: rowCountAfter(change, rowCount),
    cells: yield* moved(cells, change, (content) => followStructureChange(content, change)),
    formats: yield* moved(formats, change, (format) => format),
    columnWidths: widthsAfter(columnWidths, change),
  };
}

function* withLinesBefore(
  state: SheetState,
  change: SavedStep['change'],
): Generator<undefined, SheetState> {
  switch (change.type) {
    case 'SET_CONTENT':
    case 'SET_COLUMN_WIDTH':
      return state;
    case 'RESTORE':
      return { ...state, rowCount: change.previousRowCount };
    case 'IMPORT':
      return { rowCount: ROW_GROWTH_STEP, cells: new Map(), formats: new Map(), columnWidths: {} };
    default:
      return yield* withLinesMoved(state, reverseOf(change));
  }
}

function* moved<Value>(
  values: Map<number, Value>,
  change: StructureChange,
  follow: (value: Value) => Value,
): Generator<undefined, Map<number, Value>> {
  const result = new Map<number, Value>();
  let visited = 0;
  for (const [key, value] of values) {
    const position = positionAfter(change, cellAt(key));
    if (position) result.set(cellKey(position), follow(value));
    visited++;
    if (visited % CELLS_PER_PAUSE === 0) yield;
  }
  return result;
}

function withContents(state: SheetState, contents: CellContent[]): SheetState {
  for (const { row, column, content } of contents) {
    if (content === '') state.cells.delete(cellKey({ row, column }));
    else state.cells.set(cellKey({ row, column }), content);
  }
  return state;
}

function withFormats(state: SheetState, formats: FormattedCell[]): SheetState {
  for (const { row, column, format } of formats) {
    if (format) state.formats.set(cellKey({ row, column }), format);
    else state.formats.delete(cellKey({ row, column }));
  }
  return state;
}
