import { expect, it } from 'vitest';
import type { CellContent } from '../../contracts/cell.js';
import { cellAt, cellKey, stepBack, type SavedStep, type SheetState } from '../sheet-state.js';
import {
  finish,
  randomFrom,
  randomStructureChange,
  saveContents,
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

function restore(state: SheetState, version: number, { cells, rowCount }: SheetState) {
  const keys = new Set([...state.cells.keys(), ...cells.keys()]);
  const contents = [...keys].map((key) => ({
    ...cellAt(key),
    content: cells.get(key) ?? '',
  }));
  const saved = saveContents(state, contents);
  const change = {
    type: 'RESTORE' as const,
    version,
    rowCount,
    previousRowCount: state.rowCount,
    movesLines: true,
  };
  return { state: { ...saved.state, rowCount }, step: { change, previous: saved.previous } };
}

it('walks random histories back to every earlier sheet', () => {
  const random = randomFrom(20261226);
  for (let history = 0; history < HISTORIES; history++) {
    let state: SheetState = { rowCount: 1000, cells: new Map() };
    const states = [state];
    const steps: SavedStep[] = [];
    for (let index = 0; index < CHANGES_PER_HISTORY; index++) {
      const kind = random(20);
      if (kind === 0 && index > 0) {
        const version = 1 + random(index);
        const restored = restore(state, version, states[version]!);
        state = restored.state;
        steps.push(restored.step);
      } else if (kind < 12) {
        const cells = randomContents(random);
        const saved = saveContents(state, cells);
        state = saved.state;
        steps.push({ change: { type: 'SET_CONTENT', cells }, previous: saved.previous });
      } else {
        const change = randomStructureChange(random);
        const saved = saveStructure(state, change);
        state = saved.state;
        steps.push({ change, previous: saved.previous });
      }
      states.push(state);
    }

    let walked: SheetState = { ...state, cells: new Map(state.cells) };
    for (let version = steps.length; version > 0; version--) {
      walked = finish(stepBack(walked, steps[version - 1]!));
      expect(new Map([...walked.cells].sort())).toEqual(
        new Map([...states[version - 1]!.cells].sort()),
      );
      expect(walked.rowCount).toBeGreaterThanOrEqual(states[version - 1]!.rowCount);
    }
  }
});
