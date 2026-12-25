import { describe, expect, it } from 'vitest';
import { MAX_ROW_COUNT } from '../limits.js';
import { grownRowCount, nextRowCount } from '../row-count.js';

describe('grownRowCount', () => {
  it('keeps the row count when every edited row is inside the sheet', () => {
    expect(grownRowCount(1000, [0, 999])).toBe(1000);
  });

  it('grows to the next thousand that holds the highest edited row', () => {
    expect(grownRowCount(1000, [3, 1499])).toBe(2000);
    expect(grownRowCount(1000, [1000])).toBe(2000);
    expect(grownRowCount(1000, [4999])).toBe(5000);
  });

  it('never grows past the row limit', () => {
    expect(grownRowCount(99_000, [MAX_ROW_COUNT - 1])).toBe(MAX_ROW_COUNT);
  });
});

describe('nextRowCount', () => {
  it('adds a thousand rows up to the row limit', () => {
    expect(nextRowCount(1000)).toBe(2000);
    expect(nextRowCount(1500)).toBe(2500);
    expect(nextRowCount(99_500)).toBe(MAX_ROW_COUNT);
    expect(nextRowCount(MAX_ROW_COUNT)).toBe(MAX_ROW_COUNT);
  });
});
