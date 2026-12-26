import { expect, it } from 'vitest';
import type { CellContent } from '../../contracts/cell.js';
import type { CellFormat, FormattedCell } from '../../contracts/format.js';
import { withColumnWidth } from '../column-widths.js';
import { cellAt, cellKey, stepBack, type SavedStep, type SheetState } from '../sheet-state.js';
import {
  finish,
  randomFrom,
  randomStructureChange,
  saveContents,
  saveLook,
  saveStructure,
  type RandomBelow,
} from './random-sheet.js';

const HISTORIES = 100;
const CHANGES_PER_HISTORY = 25;

function randomContents(random: RandomBelow): CellContent[] {
  const contents = [
    `${random(99)}`,
    `=A${1 + random(8)}+$B$${1 + random(8)}`,
    `=SUM(A1:C${2 + random(7)})`,
    '=SUM(A1:Z1)',
    '=SUM(A2:A100000)',
    '',
  ];
  const cells = Array.from({ length: 4 }, () => ({
    row: random(8),
    column: random(5),
    content: contents[random(contents.length)]!,
  }));
  return [...new Map(cells.map((cell) => [cellKey(cell), cell])).values()];
}

const FORMATS: (CellFormat | null)[] = [
  { bold: true },
  { number: 'CURRENCY', fill: 'YELLOW' },
  { align: 'CENTER', italic: true },
  null,
];

function randomFormats(random: RandomBelow): FormattedCell[] {
  const cells = Array.from({ length: 4 }, () => ({
    row: random(8),
    column: random(5),
    format: FORMATS[random(FORMATS.length)]!,
  }));
  return [...new Map(cells.map((cell) => [cellKey(cell), cell])).values()];
}

function restore(state: SheetState, version: number, earlier: SheetState) {
  const { cells, formats, columnWidths, rowCount } = earlier;
  const keys = new Set([...state.cells.keys(), ...cells.keys()]);
  const contents = [...keys].map((key) => ({
    ...cellAt(key),
    content: cells.get(key) ?? '',
  }));
  const saved = saveContents(state, contents);
  const formatted = [...new Set([...state.formats.keys(), ...formats.keys()])].map((key) => ({
    ...cellAt(key),
    format: formats.get(key) ?? null,
  }));
  const look = saveLook(saved.state, formatted, columnWidths);
  const change = {
    type: 'RESTORE' as const,
    version,
    rowCount,
    previousRowCount: state.rowCount,
    movesLines: true,
  };
  return {
    state: { ...look.state, rowCount },
    step: { change, previous: saved.previous, previousLook: look.previousLook },
  };
}

it('walks random histories back to every earlier sheet', () => {
  const random = randomFrom(20261226);
  for (let history = 0; history < HISTORIES; history++) {
    let state: SheetState = {
      rowCount: 1000,
      cells: new Map(),
      formats: new Map(),
      columnWidths: {},
    };
    const states = [state];
    const steps: SavedStep[] = [];
    for (let index = 0; index < CHANGES_PER_HISTORY; index++) {
      const kind = random(20);
      if (kind === 0 && index > 0) {
        const version = 1 + random(index);
        const restored = restore(state, version, states[version]!);
        state = restored.state;
        steps.push(restored.step);
      } else if (kind < 3) {
        const column = random(6);
        const width = random(3) === 0 ? null : 40 + random(500);
        const widths = withColumnWidth(state.columnWidths, column, width);
        const { state: next, previousLook } = saveLook(state, [], widths);
        state = next;
        const change = { type: 'SET_COLUMN_WIDTH' as const, column, width };
        steps.push({ change, previous: [], previousLook });
      } else if (kind < 7) {
        const cells = random(2) === 0 ? randomContents(random) : [];
        const formats = randomFormats(random);
        const saved = saveContents(state, cells);
        const look = saveLook(saved.state, formats, state.columnWidths);
        state = look.state;
        steps.push({
          change: { type: 'SET_CONTENT', cells, formats },
          previous: saved.previous,
          previousLook: { formats: look.previousLook.formats },
        });
      } else if (kind < 12) {
        const cells = randomContents(random);
        const saved = saveContents(state, cells);
        state = saved.state;
        steps.push({ change: { type: 'SET_CONTENT', cells }, previous: saved.previous });
      } else {
        const change = randomStructureChange(random);
        const saved = saveStructure(state, change);
        state = saved.state;
        steps.push({ change, previous: saved.previous, previousLook: saved.previousLook });
      }
      states.push(state);
    }

    let walked: SheetState = {
      ...state,
      cells: new Map(state.cells),
      formats: new Map(state.formats),
    };
    for (let version = steps.length; version > 0; version--) {
      walked = finish(stepBack(walked, steps[version - 1]!));
      expect(new Map([...walked.cells].sort())).toEqual(
        new Map([...states[version - 1]!.cells].sort()),
      );
      expect(new Map([...walked.formats].sort())).toEqual(
        new Map([...states[version - 1]!.formats].sort()),
      );
      expect(walked.columnWidths).toEqual(states[version - 1]!.columnWidths);
      expect(walked.rowCount).toBeGreaterThanOrEqual(states[version - 1]!.rowCount);
    }
  }
});
