import { describe, expect, it } from 'vitest';
import type { CellContent } from '../../contracts/cell.js';
import { parseReference } from '../../formula/references.js';
import { SheetCalculator, type CalculatedCell } from '../sheet-calculator.js';
import type { CellValue } from '../values.js';

const CYCLE = { error: '#CYCLE!' };

function addressOf(name: string) {
  const address = parseReference(name);
  if (!address) throw new Error(`Bad address ${name}`);
  return address;
}

function contentsOf(cells: Record<string, string>): CellContent[] {
  return Object.entries(cells).map(([name, content]) => ({ ...addressOf(name), content }));
}

function open(cells: Record<string, string>) {
  const calculator = new SheetCalculator();
  calculator.update(contentsOf(cells));

  return {
    value: (name: string) => calculator.valueAt(addressOf(name)),
    change: (changes: Record<string, string>) => namesOf(calculator.update(contentsOf(changes))),
  };
}

function namesOf(cells: CalculatedCell[]): Record<string, CellValue> {
  return Object.fromEntries(
    cells.map(({ row, column, value }) => [`${'ABCDEFGHIJ'.charAt(column)}${row + 1}`, value]),
  );
}

describe('typed values', () => {
  it.each<[string, CellValue]>([
    ['12.5', 12.5],
    [' -3 ', -3],
    ['true', true],
    ['12 apples', '12 apples'],
    ["'=1+1", '=1+1'],
    ["'007", '007'],
    ["''quoted'", "'quoted'"],
    ['', null],
    ['=1+', { error: '#VALUE!' }],
  ])('reads %j', (content, expected) => {
    expect(open({ A1: content }).value('A1')).toEqual(expected);
  });
});

describe('recalculation', () => {
  it('computes cells in the order of their dependencies, not of their addresses', () => {
    const sheet = open({ A1: '=B1+C1', B1: '=C1*2', C1: '=D1+1', D1: '4' });

    expect(sheet.value('A1')).toBe(15);
  });

  it('reports only the cells whose value changed', () => {
    const sheet = open({ A1: '1', B1: '=A1+1', C1: '=B1*2', D1: '=A1>0', E1: '=5' });

    expect(sheet.change({ A1: '2' })).toEqual({ A1: 2, B1: 3, C1: 6 });
    expect(sheet.change({ A1: '2' })).toEqual({});
  });

  it('keeps the last content when one update names a cell twice', () => {
    const calculator = new SheetCalculator();
    const twice = [...contentsOf({ A1: '=B1' }), ...contentsOf({ A1: '7', C1: '=A1' })];

    expect(namesOf(calculator.update(twice))).toEqual({ A1: 7, C1: 7 });
  });

  it('follows ranges, also when an empty cell inside is filled or cleared', () => {
    const sheet = open({ A1: '1', B1: '=SUM(A1:A9)', C1: '=B1+1' });

    expect(sheet.change({ A5: '10' })).toEqual({ A5: 10, B1: 11, C1: 12 });
    expect(sheet.change({ A5: '' })).toEqual({ A5: null, B1: 1, C1: 2 });
    expect(sheet.change({ A10: '7' })).toEqual({ A10: 7 });
  });

  it('forgets the references of a replaced formula', () => {
    const sheet = open({ A1: '1', B1: '=A1', C1: '=SUM(A1:A3)' });

    sheet.change({ B1: '=D1', C1: 'text' });

    expect(sheet.change({ A1: '2' })).toEqual({ A1: 2 });
    expect(sheet.change({ D1: '3' })).toEqual({ D1: 3, B1: 3 });
  });

  it('reads any row up to the 100,000 limit as an empty cell and gives #REF! past it', () => {
    const sheet = open({
      A1: '=B1500',
      A2: '=SUM(B1:B100000)',
      A3: '=B100001',
      A4: '=SUM(B1:B100001)',
    });

    expect(sheet.value('A1')).toBeNull();
    expect(sheet.value('A2')).toBe(0);
    expect(sheet.value('A3')).toEqual({ error: '#REF!' });
    expect(sheet.value('A4')).toEqual({ error: '#REF!' });
    expect(sheet.change({ B1500: '7' })).toEqual({ B1500: 7, A1: 7, A2: 7 });
  });
});

describe('cycles', () => {
  it.each([
    ['one cell', { A1: '=A1+1' }],
    ['one cell inside its own range', { A1: '=SUM(A1:A3)' }],
    ['two cells', { A1: '=B1', B1: '=A1' }],
    [
      'ten cells',
      Object.fromEntries(
        Array.from({ length: 10 }, (_, row) => [`A${row + 1}`, `=A${((row + 1) % 10) + 1}+1`]),
      ),
    ],
  ])('marks every member of a cycle of %s', (_, cells) => {
    const sheet = open(cells);

    for (const name of Object.keys(cells)) expect(sheet.value(name)).toEqual(CYCLE);
  });

  it('marks members that are joined by several loops', () => {
    const sheet = open({ A1: '=B1+C1', B1: '=A1', C1: '=COUNT(B1)' });

    for (const name of ['A1', 'B1', 'C1']) expect(sheet.value(name)).toEqual(CYCLE);
  });

  it('passes the error to cells outside the cycle by the usual rules', () => {
    const sheet = open({ A1: '=B1', B1: '=A1', C1: '=A1+1', D1: '=COUNT(A1:B1)', E1: '=F1' });

    expect(sheet.value('C1')).toEqual(CYCLE);
    expect(sheet.value('D1')).toBe(0);
    expect(sheet.value('E1')).toBeNull();
  });

  it('computes the cells again when the cycle is broken', () => {
    const sheet = open({ A1: '1', B1: '=A1+1', C1: '=B1+1' });

    expect(sheet.change({ A1: '=C1' })).toEqual({ A1: CYCLE, B1: CYCLE, C1: CYCLE });
    expect(sheet.change({ A1: '5' })).toEqual({ A1: 5, B1: 6, C1: 7 });
  });
});

describe('large sheets', () => {
  const LENGTH = 10_000;

  it.each([
    ['down', (row: number) => (row === 0 ? '1' : `=A${row}+1`), 0, LENGTH - 1],
    ['up', (row: number) => (row === LENGTH - 1 ? '1' : `=A${row + 2}+1`), LENGTH - 1, 0],
  ])('computes a chain of 10,000 formulas going %s', (_, contentAt, first, last) => {
    const calculator = new SheetCalculator();
    calculator.update(
      Array.from({ length: LENGTH }, (_, row) => ({ row, column: 0, content: contentAt(row) })),
    );

    expect(calculator.valueAt({ row: last, column: 0 })).toBe(LENGTH);
    expect(calculator.update([{ row: first, column: 0, content: '2' }])).toHaveLength(LENGTH);
    expect(calculator.valueAt({ row: last, column: 0 })).toBe(LENGTH + 1);
  });
});

describe('any sequence of edits', () => {
  it('ends with the same values as opening the final sheet', () => {
    let seed = 1;
    const random = (limit: number) => {
      seed = (seed * 48_271) % 2_147_483_647;
      return seed % limit;
    };
    const cell = () => `${'ABCD'.charAt(random(4))}${random(5) + 1}`;
    const contents = [
      () => '',
      () => String(random(10)),
      () => `=${cell()}+1`,
      () => `=SUM(${cell()}:${cell()})`,
      () => `=COUNT(${cell()}:${cell()})`,
      () => `=IF(${cell()}>3,${cell()},${cell()})`,
    ];

    for (let round = 0; round < 40; round += 1) {
      const edited = new SheetCalculator();
      const final = new Map<string, CellContent>();
      for (let edit = 0; edit < 40; edit += 1) {
        const address = addressOf(cell());
        const content = contents[random(contents.length)]?.() ?? '';
        final.set(`${address.row}:${address.column}`, { ...address, content });
        edited.update([{ ...address, content }]);
      }

      const opened = new SheetCalculator();
      opened.update([...final.values()]);
      for (const address of final.values()) {
        expect(edited.valueAt(address)).toEqual(opened.valueAt(address));
      }
    }
  });
});
