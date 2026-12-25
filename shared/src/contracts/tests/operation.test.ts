import { describe, expect, it } from 'vitest';
import { operationRequestSchema, sheetChangeSchema } from '../operation.js';

const cell = { row: 0, column: 0, content: 'Rent' };

const accepts = (cells: unknown[], rest: object = {}) =>
  operationRequestSchema.safeParse({
    operationId: '3f0d5c1e-8a53-4a55-9d0b-0b8f5f3a7c11',
    baseVersion: 0,
    addressedAt: 0,
    change: { type: 'SET_CONTENT', cells },
    ...rest,
  }).success;

describe('operationRequestSchema', () => {
  it('accepts the first and the last possible cell, and clearing a cell', () => {
    expect(accepts([cell, { row: 99_999, column: 25, content: '' }])).toBe(true);
  });

  it.each([
    ['a row below the sheet', { ...cell, row: 100_000 }],
    ['a negative row', { ...cell, row: -1 }],
    ['a 27th column', { ...cell, column: 26 }],
    ['a fractional column', { ...cell, column: 0.5 }],
    ['content over the limit', { ...cell, content: 'x'.repeat(2_001) }],
    ['a null character, which PostgreSQL cannot store', { ...cell, content: 'a\0b' }],
    ['half of a surrogate pair, which PostgreSQL cannot store', { ...cell, content: '\ud83d' }],
  ])('rejects %s', (_name, invalid) => {
    expect(accepts([invalid])).toBe(false);
  });

  it('keeps emoji and content of exactly the longest length', () => {
    expect(accepts([{ ...cell, content: '😀'.repeat(1_000) }])).toBe(true);
  });

  it('takes 1 to 10,000 cells, each address once', () => {
    const cells = Array.from({ length: 10_001 }, (_, row) => ({ ...cell, row }));

    expect(accepts([])).toBe(false);
    expect(accepts(cells.slice(0, 10_000))).toBe(true);
    expect(accepts(cells)).toBe(false);
    expect(accepts([cell, { ...cell, content: 'again' }])).toBe(false);
  });

  it('rejects a negative base version, no addressedAt and an id that is not a UUID', () => {
    expect(accepts([cell], { baseVersion: -1 })).toBe(false);
    expect(accepts([cell], { addressedAt: undefined })).toBe(false);
    expect(accepts([cell], { operationId: '1' })).toBe(false);
  });
});

describe('conditions of a change', () => {
  const seenCell = { ...cell, baseVersion: 3 };

  it('may come with a request: a version per cell and saving all or nothing', () => {
    expect(accepts([seenCell, { ...cell, row: 1 }], { allOrNothing: true })).toBe(true);
    expect(accepts([{ ...cell, baseVersion: -1 }])).toBe(false);
  });

  it('are not part of a saved change', () => {
    expect(sheetChangeSchema.safeParse({ type: 'SET_CONTENT', cells: [seenCell] }).success).toBe(
      false,
    );
  });
});
