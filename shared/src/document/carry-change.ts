import type { SavedStructureChange, StructureChange } from '../contracts/structure.js';
import { followStructureChange } from '../formula/move-references.js';
import { axisOf, isInsert, lineCountOf, linesAfter, positionAfter } from './structure-change.js';

interface Position {
  row: number;
  column: number;
}

interface CellToCarry extends Position {
  content: string;
}

export type CarriedCell<Cell> =
  { cell: Cell } | { deletedAt: number; reason: 'DELETED' | 'RESTORED' };

export type CarriedStructureChange = StructureChange | 'ALREADY_DELETED' | 'CHANGED_INSIDE';

export function carryCell<Cell extends CellToCarry>(
  cell: Cell,
  later: Iterable<SavedStructureChange>,
): CarriedCell<Cell> {
  return carry(cell, later, (moved, change) => ({
    ...moved,
    content: followStructureChange(moved.content, change),
  }));
}

export function carryPosition<Cell extends Position>(
  cell: Cell,
  later: Iterable<SavedStructureChange>,
): CarriedCell<Cell> {
  return carry(cell, later, (moved) => moved);
}

function carry<Cell extends Position>(
  cell: Cell,
  later: Iterable<SavedStructureChange>,
  follow: (moved: Cell, change: StructureChange) => Cell,
): CarriedCell<Cell> {
  let carried = cell;
  for (const { version, change } of later) {
    if (change.type === 'RESTORE') return { deletedAt: version, reason: 'RESTORED' };
    const moved = positionAfter(change, carried);
    if (!moved) return { deletedAt: version, reason: 'DELETED' };
    carried = follow(moved, change);
  }
  return { cell: carried };
}

export function carryStructureChange(
  change: StructureChange,
  later: Iterable<SavedStructureChange>,
): CarriedStructureChange {
  let carried = change;
  for (const { change: earlier } of later) {
    if (earlier.type === 'RESTORE') return 'CHANGED_INSIDE';
    if (axisOf(earlier) !== axisOf(carried)) continue;
    const next = isInsert(carried) ? carryInsert(carried, earlier) : carryDelete(carried, earlier);
    if (typeof next === 'string') return next;
    carried = next;
  }
  return carried;
}

function carryInsert(change: StructureChange, earlier: StructureChange): StructureChange {
  const { at } = change;
  if (at < earlier.at) return change;
  const moved = isInsert(earlier) ? at + earlier.count : Math.max(at - earlier.count, earlier.at);
  return { ...change, at: Math.min(moved, lineCountOf(change) - change.count) };
}

function carryDelete(change: StructureChange, earlier: StructureChange): CarriedStructureChange {
  const lines = { first: change.at, last: change.at + change.count - 1 };
  const isSplit = isInsert(earlier) && earlier.at > lines.first && earlier.at <= lines.last;
  if (isSplit) return 'CHANGED_INSIDE';
  const after = linesAfter(earlier, lines);
  if (!after) return 'ALREADY_DELETED';
  return { ...change, at: after.first, count: after.last - after.first + 1 };
}
