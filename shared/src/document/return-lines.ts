import type { CellContent } from '../contracts/cell.js';
import type { ColumnWidths, FormattedCell, SheetLook } from '../contracts/format.js';
import type { SavedStructureChange, StructureChange } from '../contracts/structure.js';
import { followStructureChange } from '../formula/move-references.js';
import { carryCell, carryPosition, carryStructureChange } from './carry-change.js';
import { axisOf, isInsert, lineCountOf, positionAfter, reverseOf } from './structure-change.js';

export interface ReturnedFormula {
  shown: CellContent;
  returned: CellContent;
}

export interface ReturnedLines {
  insert: StructureChange;
  cells: CellContent[];
  formulas: ReturnedFormula[];
  formats: FormattedCell[];
  columnWidths: ColumnWidths;
}

export function returnLines(
  deletion: StructureChange,
  previous: CellContent[],
  later: SavedStructureChange[],
  previousLook?: SheetLook,
): ReturnedLines | null {
  const around = carryAroundLines(reverseOf(deletion), later);
  if (!around) return null;

  const result: ReturnedLines = {
    insert: around.insert,
    cells: [],
    formulas: [],
    formats: returnedFormats(previousLook?.formats ?? [], around.later),
    columnWidths: returnedWidths(deletion, previousLook?.columnWidths ?? {}, around.later),
  };
  for (const cell of previous) {
    const carried = carryCell(cell, around.later);
    if (!('cell' in carried)) continue;
    const position = positionAfter(deletion, cell);
    if (!position) {
      result.cells.push(carried.cell);
      continue;
    }
    const content = followStructureChange(cell.content, deletion);
    const shown = carryCell({ ...position, content }, later);
    if ('cell' in shown) result.formulas.push({ shown: shown.cell, returned: carried.cell });
  }
  return result;
}

function returnedFormats(formats: FormattedCell[], later: SavedStructureChange[]): FormattedCell[] {
  return formats.flatMap((formatted) => {
    const carried = carryPosition(formatted, later);
    return 'cell' in carried ? [carried.cell] : [];
  });
}

function returnedWidths(
  deletion: StructureChange,
  widths: ColumnWidths,
  later: SavedStructureChange[],
): ColumnWidths {
  if (deletion.type !== 'DELETE_COLUMNS') return {};
  const returned: ColumnWidths = {};
  for (const [column, width] of Object.entries(widths)) {
    const position = { row: 0, column: Number(column) };
    if (positionAfter(deletion, position)) continue;
    const carried = carryPosition(position, later.filter(movesColumns));
    if ('cell' in carried) returned[carried.cell.column] = width;
  }
  return returned;
}

function movesColumns({ change }: SavedStructureChange): boolean {
  return change.type !== 'RESTORE' && axisOf(change) === 'column';
}

function carryAroundLines(insert: StructureChange, later: SavedStructureChange[]) {
  const around: SavedStructureChange[] = [];
  let carried = insert;
  for (const { version, change } of later) {
    if (change.type === 'RESTORE') return null;
    for (const part of partsAround(carried, change)) around.push({ version, change: part });
    const next = carryStructureChange(carried, [{ version, change }]);
    if (typeof next === 'string') return null;
    carried = next;
  }
  return { insert: carried, later: around };
}

function partsAround(lines: StructureChange, change: StructureChange): StructureChange[] {
  if (axisOf(change) !== axisOf(lines)) return [change];
  if (isInsert(change)) return change.at <= lines.at ? [change] : insideSheet(below(lines, change));

  const above = Math.min(Math.max(lines.at - change.at, 0), change.count);
  const partBelow = { ...change, at: change.at + above, count: change.count - above };
  const partAbove = { ...change, count: above };
  return [...insideSheet(below(lines, partBelow)), ...insideSheet(partAbove)];
}

function below({ count }: StructureChange, change: StructureChange): StructureChange {
  return { ...change, at: change.at + count };
}

function insideSheet(change: StructureChange): StructureChange[] {
  const count = Math.min(change.count, lineCountOf(change) - change.at);
  return count > 0 ? [{ ...change, count }] : [];
}
