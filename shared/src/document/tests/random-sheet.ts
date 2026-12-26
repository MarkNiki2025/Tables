import type { CellContent } from '../../contracts/cell.js';
import type { StructureChange } from '../../contracts/structure.js';
import { followStructureChange } from '../../formula/move-references.js';
import { cellAt, cellKey, withLinesMoved, type SheetState } from '../sheet-state.js';
import { positionAfter, reverseOf } from '../structure-change.js';

const STRUCTURE_TYPES = ['INSERT_ROWS', 'DELETE_ROWS', 'INSERT_COLUMNS', 'DELETE_COLUMNS'] as const;

export type RandomBelow = (limit: number) => number;

export function randomFrom(seed: number): RandomBelow {
  let state = seed;
  return (limit) => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fffffff;
    return (state >> 8) % limit;
  };
}

export function randomStructureChange(random: RandomBelow): StructureChange {
  return { type: STRUCTURE_TYPES[random(4)]!, at: random(7), count: 1 + random(3) };
}

export function finish<Result>(steps: Generator<undefined, Result>): Result {
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

export function saveStructure(state: SheetState, change: StructureChange) {
  const previous: CellContent[] = [];
  for (const [key, content] of state.cells) {
    const position = positionAfter(change, cellAt(key));
    const followed = followStructureChange(content, change);
    const isRestorable = followStructureChange(followed, reverseOf(change)) === content;
    if (!position || !isRestorable) previous.push({ ...cellAt(key), content });
  }
  return { state: finish(withLinesMoved(state, change)), previous };
}

export function saveContents(state: SheetState, contents: CellContent[]) {
  const previous = contents.map((cell) => ({
    ...cell,
    content: state.cells.get(cellKey(cell)) ?? '',
  }));
  const cells = new Map(state.cells);
  for (const cell of contents) {
    if (cell.content === '') cells.delete(cellKey(cell));
    else cells.set(cellKey(cell), cell.content);
  }
  return { state: { ...state, cells }, previous };
}
