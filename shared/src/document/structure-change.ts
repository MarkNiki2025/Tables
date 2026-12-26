import type { StructureChange } from '../contracts/structure.js';
import { COLUMN_COUNT, MAX_ROW_COUNT } from './limits.js';

export type Axis = 'row' | 'column';

export interface Lines {
  first: number;
  last: number;
}

export function axisOf({ type }: StructureChange): Axis {
  return type === 'INSERT_ROWS' || type === 'DELETE_ROWS' ? 'row' : 'column';
}

export function isInsert({ type }: StructureChange): boolean {
  return type === 'INSERT_ROWS' || type === 'INSERT_COLUMNS';
}

const REVERSE_TYPE = {
  INSERT_ROWS: 'DELETE_ROWS',
  DELETE_ROWS: 'INSERT_ROWS',
  INSERT_COLUMNS: 'DELETE_COLUMNS',
  DELETE_COLUMNS: 'INSERT_COLUMNS',
} as const;

export function reverseOf({ type, at, count }: StructureChange): StructureChange {
  return { type: REVERSE_TYPE[type], at, count };
}

export function lineCountOf(change: StructureChange): number {
  return axisOf(change) === 'row' ? MAX_ROW_COUNT : COLUMN_COUNT;
}

export function linesAfter(change: StructureChange, { first, last }: Lines): Lines | null {
  const { at, count } = change;
  const after = isInsert(change)
    ? {
        first: first < at ? first : first + count,
        last: Math.min(last < at ? last : last + count, lineCountOf(change) - 1),
      }
    : {
        first: first < at ? first : Math.max(first - count, at),
        last: last < at ? last : Math.max(last - count, at - 1),
      };
  return after.first <= after.last ? after : null;
}

export function positionAfter<Position extends { row: number; column: number }>(
  change: StructureChange,
  position: Position,
): Position | null {
  const axis = axisOf(change);
  const line = position[axis];
  const after = linesAfter(change, { first: line, last: line });
  return after && { ...position, [axis]: after.first };
}
