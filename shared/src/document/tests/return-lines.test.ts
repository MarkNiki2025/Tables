import { expect, it } from 'vitest';
import type { CellPosition } from '../../contracts/cell.js';
import {
  FILL_COLORS,
  NUMBER_FORMATS,
  type CellFormat,
  type ColumnWidths,
  type SheetLook,
} from '../../contracts/format.js';
import type { SavedStructureChange, StructureChange } from '../../contracts/structure.js';
import { returnLines } from '../return-lines.js';
import { cellAt, cellKey, withLinesMoved, type SheetState } from '../sheet-state.js';
import { axisOf } from '../structure-change.js';
import { finish, randomFrom, randomStructureChange, saveStructure } from './random-sheet.js';

const RUNS = 400;
const LINES = 9;
const LABEL_COLUMNS = 8;

const WIDTHS: ColumnWidths = Object.fromEntries(
  Array.from({ length: 26 }, (_, column) => [column, 50 + column]),
);

function sheetOfLabelsAndReferences(): SheetState {
  const cells = new Map<number, string>();
  for (let row = 0; row < LINES; row++) {
    for (let column = 0; column < LABEL_COLUMNS; column++) {
      const isLabel = (row + column) % 2 === 0;
      const target = {
        row: (row * 5 + column + 1) % LINES,
        column: (column * 3 + 2) % LABEL_COLUMNS,
      };
      if ((target.row + target.column) % 2 !== 0) target.row = (target.row + 1) % LINES;
      if ((target.row + target.column) % 2 !== 0) target.row = (target.row + 1) % LINES;
      const name = `${String.fromCharCode(65 + target.column)}${target.row + 1}`;
      cells.set(
        cellKey({ row, column }),
        isLabel ? `label ${row}:${column}` : `=CONCAT("${row}:${column}",${name})`,
      );
    }
  }
  const formats = new Map([...cells.keys()].map((key) => [key, formatFrom(cellAt(key))]));
  return { rowCount: 1000, cells, formats, columnWidths: WIDTHS };
}

function formatFrom({ row, column }: CellPosition): CellFormat {
  return { fill: FILL_COLORS[row % 8]!, number: NUMBER_FORMATS[column % 3]!, bold: true };
}

function expectLabelsToKeepTheirLook({ cells, formats, columnWidths }: SheetState) {
  for (const [key, content] of cells) {
    const label = /^label (\d+):(\d+)$/.exec(content);
    if (!label) continue;
    const origin = { row: Number(label[1]), column: Number(label[2]) };
    expect(formats.get(key)).toEqual(formatFrom(origin));
    expect(columnWidths[cellAt(key).column]).toBe(WIDTHS[origin.column]);
  }
}

function meaningOf(state: SheetState): Map<string, string> {
  const meaning = new Map<string, string>();
  for (const content of state.cells.values()) {
    const formula = /^=CONCAT\("(.+)",(?:([A-Z])(\d+)|#REF!)\)$/.exec(content);
    if (!formula) meaning.set(content, 'label');
    else {
      const [, name = '', column, row] = formula;
      const target =
        column === undefined
          ? undefined
          : state.cells.get(cellKey({ row: Number(row) - 1, column: column.charCodeAt(0) - 65 }));
      meaning.set(name, target ?? 'nothing');
    }
  }
  return meaning;
}

function undoDeletion(
  state: SheetState,
  deletion: StructureChange,
  previous: Parameters<typeof returnLines>[1],
  later: SavedStructureChange[],
  previousLook: SheetLook,
): SheetState {
  const lines = returnLines(deletion, previous, later, previousLook);
  if (!lines) throw new Error('The lines cannot return');
  for (const { shown } of lines.formulas) {
    expect(state.cells.get(cellKey(shown))).toBe(shown.content);
  }
  const moved = finish(withLinesMoved(state, lines.insert));
  const { cells, formats } = moved;
  for (const cell of [...lines.cells, ...lines.formulas.map(({ returned }) => returned)]) {
    cells.set(cellKey(cell), cell.content);
  }
  for (const cell of lines.formats) if (cell.format) formats.set(cellKey(cell), cell.format);
  return { ...moved, columnWidths: { ...moved.columnWidths, ...lines.columnWidths } };
}

it('returns deleted lines after later changes, with every formula pointing at the same cell', () => {
  const random = randomFrom(20261227);
  for (let run = 0; run < RUNS; run++) {
    const original = sheetOfLabelsAndReferences();
    const deletion: StructureChange = {
      type: random(2) === 0 ? 'DELETE_ROWS' : 'DELETE_COLUMNS',
      at: random(6),
      count: 1 + random(3),
    };
    const deleted = saveStructure(original, deletion);
    const later: (SavedStructureChange & { change: StructureChange })[] = [];
    let state = deleted.state;
    for (let index = random(5); index > 0; index--) {
      const change = randomStructureChange(random);
      state = finish(withLinesMoved(state, change));
      later.push({ version: later.length + 2, change });
    }

    const undone = undoDeletion(state, deletion, deleted.previous, later, deleted.previousLook);
    expectLabelsToKeepTheirLook(undone);

    const labels = new Set([...undone.cells.values()].filter((each) => each.startsWith('label')));
    const expected = meaningOf(original);
    for (const [name, target] of meaningOf(undone)) {
      if (target === 'label') continue;
      const meant = expected.get(name)!;
      expect(`${name} ${target}`).toBe(`${name} ${labels.has(meant) ? meant : 'nothing'}`);
    }
    if (later.every(({ change }) => axisOf(change) === axisOf(deletion))) {
      const returned = deleted.previous.filter(({ content }) => content.startsWith('label'));
      for (const { content } of returned) expect(labels).toContain(content);
    }
    if (later.length === 0) expect(undone.cells).toEqual(new Map(original.cells));
  }
});
