import { describe, expect, it } from 'vitest';
import { sheetRequestSchema } from '../operation.js';

const accepts = (change: object) =>
  sheetRequestSchema.safeParse({
    operationId: '3f0d5c1e-8a53-4a55-9d0b-0b8f5f3a7c11',
    baseVersion: 0,
    addressedAt: 0,
    change,
  }).success;

describe('sheetRequestSchema', () => {
  it.each([
    [{ type: 'SET_CONTENT', cells: [{ row: 0, column: 0, content: 'Rent' }] }, true],
    [{ type: 'INSERT_ROWS', at: 99_000, count: 1_000 }, true],
    [{ type: 'INSERT_ROWS', at: 0, count: 1_001 }, false],
    [{ type: 'INSERT_ROWS', at: 99_999, count: 2 }, false],
    [{ type: 'DELETE_ROWS', at: 0, count: 100_000 }, true],
    [{ type: 'DELETE_ROWS', at: 1, count: 100_000 }, false],
    [{ type: 'INSERT_COLUMNS', at: 26, count: 1 }, false],
    [{ type: 'DELETE_COLUMNS', at: 25, count: 1 }, true],
    [{ type: 'DELETE_COLUMNS', at: 25, count: 2 }, false],
    [{ type: 'DELETE_ROWS', at: -1, count: 1 }, false],
    [{ type: 'DELETE_ROWS', at: 0, count: 0 }, false],
  ])('answers %o with %s', (change, expected) => {
    expect(accepts(change)).toBe(expected);
  });
});
