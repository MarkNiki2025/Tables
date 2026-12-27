import { describe, expect, it } from 'vitest';
import {
  copiedRange,
  movedCells,
  pastedCells,
  readBlock,
  type FilledCell,
} from '@features/sheet/grid/pasteCells';

const nothing = () => '';
const range = (top: number, left: number, bottom = top, right = left) => ({
  top,
  left,
  bottom,
  right,
});

function sheetOf(filled: FilledCell[]) {
  return (row: number, column: number) =>
    filled.find((cell) => cell.row === row && cell.column === column)?.content ?? '';
}

describe('copying', () => {
  it('stops at the last filled row and column of the range', () => {
    const filled = [
      { row: 0, column: 0 },
      { row: 2, column: 1 },
      { row: 9, column: 9 },
    ];
    expect(copiedRange(range(0, 0, 5, 5), filled)).toEqual(range(0, 0, 2, 1));
    expect(copiedRange(range(4, 4, 6, 6), filled)).toEqual(range(4, 4));
  });

  it('reads the block row by row', () => {
    const read = sheetOf([
      { row: 0, column: 0, content: 'a' },
      { row: 1, column: 1, content: 'd' },
    ]);
    expect(readBlock(range(0, 0, 1, 1), read)).toEqual([
      ['a', ''],
      ['', 'd'],
    ]);
  });
});

describe('pasting', () => {
  it('shifts relative references and keeps fixed ones', () => {
    const pasted = pastedCells([['=A1+$B$1']], { row: 0, column: 2 }, range(1, 2), nothing);
    expect(pasted).toEqual({
      cells: [{ row: 1, column: 2, content: '=A2+$B$1' }],
      area: range(1, 2),
    });
  });

  it('turns a reference that leaves the sheet into #REF!', () => {
    const pasted = pastedCells([['=A1']], { row: 1, column: 1 }, range(0, 1), nothing);
    expect(typeof pasted === 'string' ? '' : pasted.cells[0]?.content).toContain('#REF!');
  });

  it('pastes values from outside without shifting', () => {
    const pasted = pastedCells([['=A1']], null, range(5, 5), nothing);
    expect(pasted).toMatchObject({ cells: [{ row: 5, column: 5, content: '=A1' }] });
  });

  it('fills a range with one cell and repeats a block only on exact multiples', () => {
    const filled = pastedCells([['x']], null, range(0, 0, 1, 2), nothing);
    expect(filled).toMatchObject({ area: range(0, 0, 1, 2) });
    expect(typeof filled === 'string' ? [] : filled.cells).toHaveLength(6);

    const repeated = pastedCells([['a', 'b']], null, range(0, 0, 1, 3), nothing);
    expect(typeof repeated === 'string' ? [] : repeated.cells.map((cell) => cell.content)).toEqual([
      'a',
      'b',
      'a',
      'b',
      'a',
      'b',
      'a',
      'b',
    ]);

    const once = pastedCells([['a', 'b']], null, range(0, 0, 0, 2), nothing);
    expect(once).toMatchObject({ area: range(0, 0, 0, 1) });
  });

  it('clears filled targets with empty cells and skips empty ones', () => {
    const current = sheetOf([{ row: 0, column: 1, content: 'old' }]);
    const pasted = pastedCells([['', '']], null, range(0, 0), current);
    expect(pasted).toMatchObject({ cells: [{ row: 0, column: 1, content: '' }] });
  });

  it('refuses a block that goes past column Z or row 100,000', () => {
    expect(pastedCells([['a', 'b']], null, range(0, 25), nothing)).toBe('PAST_LAST_COLUMN');
    expect(pastedCells([['a'], ['b']], null, range(99_999, 0), nothing)).toBe('PAST_LAST_ROW');
  });
});

describe('moving', () => {
  it('moves the cells, clears the source and makes formulas follow them', () => {
    const moved = movedCells(range(0, 0), { row: 4, column: 2 }, [
      { row: 0, column: 0, content: '5' },
      { row: 1, column: 0, content: '=A1*2' },
      { row: 2, column: 0, content: '=SUM(A1:A2)' },
    ]);
    expect(moved).toEqual({
      cells: [
        { row: 4, column: 2, content: '5' },
        { row: 0, column: 0, content: '' },
        { row: 1, column: 0, content: '=C5*2' },
      ],
      area: range(4, 2),
    });
  });

  it('keeps references inside a moved block pointing inside it and clears covered cells', () => {
    const moved = movedCells(range(0, 0, 1, 0), { row: 1, column: 0 }, [
      { row: 0, column: 0, content: '1' },
      { row: 1, column: 0, content: '=A1+1' },
      { row: 2, column: 0, content: 'covered' },
    ]);
    expect(typeof moved === 'string' ? [] : moved.cells).toEqual(
      expect.arrayContaining([
        { row: 1, column: 0, content: '1' },
        { row: 2, column: 0, content: '=A2+1' },
        { row: 0, column: 0, content: '' },
      ]),
    );
    expect(typeof moved === 'string' ? [] : moved.cells).toHaveLength(3);
  });

  it('refuses a move past column Z', () => {
    expect(movedCells(range(0, 0, 0, 1), { row: 0, column: 25 }, [])).toBe('PAST_LAST_COLUMN');
  });
});
