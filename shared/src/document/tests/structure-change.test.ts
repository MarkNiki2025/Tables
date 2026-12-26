import { describe, expect, it } from 'vitest';
import type { SavedStructureChange, StructureChange } from '../../contracts/structure.js';
import { carryCell, carryStructureChange } from '../carry-change.js';
import { rowCountAfter } from '../row-count.js';
import { positionAfter } from '../structure-change.js';

const change = (type: StructureChange['type'], at: number, count = 1): StructureChange => ({
  type,
  at,
  count,
});

const saved = (...changes: StructureChange[]): SavedStructureChange[] =>
  changes.map((each, index) => ({ version: index + 5, change: each }));

describe('positionAfter', () => {
  it.each([
    ['above an insert', change('INSERT_ROWS', 5, 2), { row: 4, column: 1 }, { row: 4, column: 1 }],
    ['at an insert', change('INSERT_ROWS', 5, 2), { row: 5, column: 1 }, { row: 7, column: 1 }],
    ['over the edge', change('INSERT_COLUMNS', 0), { row: 5, column: 25 }, null],
    ['deleted', change('DELETE_ROWS', 5, 2), { row: 6, column: 1 }, null],
    ['below a delete', change('DELETE_ROWS', 5, 2), { row: 7, column: 1 }, { row: 5, column: 1 }],
    ['right of it', change('DELETE_COLUMNS', 0), { row: 5, column: 1 }, { row: 5, column: 0 }],
  ])('moves a cell %s', (_name, applied, position, expected) => {
    expect(positionAfter(applied, position)).toEqual(expected);
  });
});

describe('rowCountAfter', () => {
  it.each([
    [change('INSERT_ROWS', 0, 3), 1_000, 1_003],
    [change('INSERT_ROWS', 0, 3), 99_999, 100_000],
    [change('DELETE_ROWS', 0, 300), 2_000, 1_700],
    [change('DELETE_ROWS', 1_990, 300), 2_000, 1_990],
    [change('DELETE_ROWS', 0, 300), 1_000, 1_000],
    [change('DELETE_COLUMNS', 0, 3), 2_000, 2_000],
  ])('after %o turns %i rows into %i', (applied, rowCount, expected) => {
    expect(rowCountAfter(applied, rowCount)).toBe(expected);
  });
});

describe('carryCell', () => {
  const cell = { row: 4, column: 0, content: '=A4+B9', baseVersion: 3 };

  it('takes the address and the formula through every later change in order', () => {
    const later = saved(
      change('INSERT_ROWS', 1),
      change('DELETE_ROWS', 0),
      change('INSERT_COLUMNS', 1),
    );

    expect(carryCell(cell, later)).toEqual({ cell: { ...cell, content: '=A4+C9' } });
  });

  it('says which change deleted the cell, even when a line is inserted there later', () => {
    const later = saved(
      change('INSERT_ROWS', 0),
      change('DELETE_ROWS', 5),
      change('INSERT_ROWS', 5),
    );

    expect(carryCell(cell, later)).toEqual({ deletedAt: 6, reason: 'DELETED' });
  });
});

describe('carryStructureChange', () => {
  it.each([
    ['insert, same place', change('INSERT_ROWS', 3), change('INSERT_ROWS', 3, 2), 5, 1],
    ['insert, inside deleted lines', change('INSERT_ROWS', 4), change('DELETE_ROWS', 2, 5), 2, 1],
    [
      'insert, pushed to the edge',
      change('INSERT_COLUMNS', 25),
      change('INSERT_COLUMNS', 0),
      25,
      1,
    ],
    ['delete, partly deleted', change('DELETE_ROWS', 3, 4), change('DELETE_ROWS', 5, 9), 3, 2],
    ['delete, insert right before', change('DELETE_ROWS', 3, 4), change('INSERT_ROWS', 3), 4, 4],
    ['delete, insert right after', change('DELETE_ROWS', 3, 4), change('INSERT_ROWS', 7), 3, 4],
    ['delete, other axis', change('DELETE_ROWS', 3, 4), change('DELETE_COLUMNS', 0, 9), 3, 4],
  ])('carries an %s', (_name, requested, earlier, at, count) => {
    expect(carryStructureChange(requested, saved(earlier))).toEqual({ ...requested, at, count });
  });

  it('reports lines that are already deleted, and lines inserted inside a delete', () => {
    const requested = change('DELETE_ROWS', 3, 4);

    expect(carryStructureChange(requested, saved(change('DELETE_ROWS', 2, 9)))).toBe(
      'ALREADY_DELETED',
    );
    expect(carryStructureChange(requested, saved(change('INSERT_ROWS', 4)))).toBe('CHANGED_INSIDE');
  });
});
