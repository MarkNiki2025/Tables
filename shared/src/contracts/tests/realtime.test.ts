import { describe, expect, it } from 'vitest';
import { missedOperationsQuerySchema } from '../operation.js';
import { joinAnswerSchema, presenceSchema, selectionUpdateSchema } from '../realtime.js';

const id = '3f0d5c1e-8a53-4a55-9d0b-0b8f5f3a7c11';
const cell = (row: number, column: number) => ({ row, column });

describe('selectionUpdateSchema', () => {
  it.each([
    ['one cell', { from: cell(3, 2), to: cell(3, 2) }],
    ['the whole largest sheet', { from: cell(0, 0), to: cell(99_999, 25) }],
    ['no selection', null],
  ])('accepts %s', (_name, selection) => {
    expect(selectionUpdateSchema.safeParse(selection).success).toBe(true);
  });

  it.each([
    ['swapped rows', { from: cell(3, 0), to: cell(2, 0) }],
    ['swapped columns', { from: cell(0, 3), to: cell(0, 2) }],
    ['a row outside the largest sheet', { from: cell(0, 0), to: cell(100_000, 0) }],
    ['extra data', { from: cell(0, 0), to: cell(0, 0), note: 'x' }],
  ])('rejects %s', (_name, selection) => {
    expect(selectionUpdateSchema.safeParse(selection).success).toBe(false);
  });
});

it('never carries more about a participant than the contract names', () => {
  const participant = { id, name: 'Olena', color: 0, selection: null };

  expect(presenceSchema.safeParse([participant]).success).toBe(true);
  expect(presenceSchema.safeParse([{ ...participant, email: 'o@example.com' }]).success).toBe(
    false,
  );
  expect(presenceSchema.safeParse([{ ...participant, color: 8 }]).success).toBe(false);
});

it('answers a join with a version or with an error code', () => {
  const joined = { ok: true, version: 0, participantId: id };

  expect(joinAnswerSchema.safeParse(joined).success).toBe(true);
  expect(joinAnswerSchema.safeParse({ ok: false, error: { code: 'NOT_FOUND' } }).success).toBe(
    true,
  );
  expect(joinAnswerSchema.safeParse({ ok: false, version: 0 }).success).toBe(false);
});

it('reads the version after which operations are missing from the query', () => {
  expect(missedOperationsQuerySchema.parse({ after: '12' })).toEqual({ after: 12 });
  for (const after of ['', '-1', '1.5', '1e3', 'x', undefined, ['1', '2']]) {
    expect(missedOperationsQuerySchema.safeParse({ after }).success).toBe(false);
  }
});
