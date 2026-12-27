import { describe, expect, it } from 'vitest';
import { fillArea, fillCells } from '@features/sheet/grid/fillCells';

describe('fillCells', () => {
  it('continues equal steps exactly, backwards too, and shifts formulas keeping $', () => {
    const contents: Record<string, string> = {
      '1:0': '0.1',
      '2:0': '0.2',
      '1:1': '=A2+$A$2',
      '2:1': 'x',
    };
    const source = { top: 1, left: 0, bottom: 2, right: 1 };
    const fill = (row: number) => {
      const area = fillArea(source, { row, column: 1 });
      return area && fillCells(source, area, (r, c) => contents[`${r}:${c}`] ?? '');
    };

    expect(fill(4)?.map((cell) => cell.content)).toEqual(['0.3', '0.4', '=A4+$A$2', 'x']);
    expect(fill(0)?.map((cell) => cell.content)).toEqual(['0', 'x']);
  });
});
