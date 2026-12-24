import { describe, expect, it } from 'vitest';
import { FORMULA_MAX_LENGTH } from '../../formula/limits.js';
import { parseFormula } from '../../formula/parse-formula.js';
import { evaluateFormula } from '../evaluate-formula.js';
import type { CellReader } from '../functions.js';
import { TEXT_MAX_LENGTH, type CellValue } from '../values.js';

const sheet: CellValue[][] = [
  [10, 'Rent', true, { error: '#DIV/0!' }],
  [20, '5', null, { error: '#REF!' }],
  [30, null, false, 7],
];

function readerOf(rows: CellValue[][]): CellReader {
  return {
    valueAt: ({ row, column }) => rows[row]?.[column] ?? null,
    *filledValues(from, to) {
      for (const cells of rows.slice(from.row, to.row + 1)) {
        for (const value of cells.slice(from.column, to.column + 1)) {
          if (value !== null) yield value;
        }
      }
    },
  };
}

function calculate(content: string, rows = sheet): CellValue {
  const parsed = parseFormula(content);
  if (!parsed.ok) throw new Error(`${content}: ${JSON.stringify(parsed.problem)}`);
  return evaluateFormula(parsed.formula, readerOf(rows));
}

const check = (content: string, expected: CellValue) => {
  expect(calculate(content)).toEqual(expected);
};

describe('arithmetic', () => {
  it.each<[string, CellValue]>([
    ['=1+2*3', 7],
    ['=-2^2', 4],
    ['=0-2^2', -4],
    ['=2^3^2', 512],
    ['=7/2', 3.5],
    ['=A1+A2', 30],
    ['=C2+1', 1],
    ['=C1+1', 2],
    ['=B2*2', 10],
    ['=" 1.5 "+1', 2.5],
    ['=--"3"', 3],
    ['=-0', 0],
    ['=B1+1', { error: '#VALUE!' }],
    ['=""+1', { error: '#VALUE!' }],
    ['="0x10"+1', { error: '#VALUE!' }],
    ['=1/0', { error: '#DIV/0!' }],
    ['=1/C2', { error: '#DIV/0!' }],
    ['=0^-1', { error: '#DIV/0!' }],
    ['=(0-1)^0.5', { error: '#VALUE!' }],
    ['=10^308*10', { error: '#VALUE!' }],
    ['=A1:A3+1', { error: '#VALUE!' }],
    ['=A1:A3', { error: '#VALUE!' }],
  ])('%s', check);
});

describe('text and comparisons', () => {
  it.each<[string, CellValue]>([
    ['="a"&1.5&TRUE&C2', 'a1.5TRUE'],
    ['=(0.1+0.2)&""', '0.3'],
    ['=0.1+0.2=0.3', true],
    ['="rent"=B1', true],
    ['="a"<>"b"', true],
    ['="і"<"ї"', true],
    ['="г"<"ґ"', true],
    ['=10>9', true],
    ['="10">"9"', false],
    ['=5="5"', false],
    ['=999<"a"', true],
    ['="z"<FALSE', true],
    ['=C2=0', true],
    ['=C2=""', true],
    ['=C2=FALSE', true],
    ['=C2', null],
  ])('%s', check);
});

describe('error propagation', () => {
  it.each<[string, CellValue]>([
    ['=D1+1', { error: '#DIV/0!' }],
    ['=1+D2', { error: '#REF!' }],
    ['=D1+D2', { error: '#DIV/0!' }],
    ['=D2&D1', { error: '#REF!' }],
    ['=-D1', { error: '#DIV/0!' }],
    ['=D1=D1', { error: '#DIV/0!' }],
    ['=SUM(A1:D3)', { error: '#DIV/0!' }],
    ['=SUM(A1:ZZ999999)', { error: '#REF!' }],
    ['=ROUND(1,D2)', { error: '#REF!' }],
    ['=CONCAT("a",D1:D3)', { error: '#DIV/0!' }],
    ['=IF(D1,1,2)', { error: '#DIV/0!' }],
    ['=total+1', { error: '#NAME?' }],
    ['=FOO(1)', { error: '#NAME?' }],
    ['=__PROTO__(1)', { error: '#NAME?' }],
    ['=#CYCLE!', { error: '#CYCLE!' }],
  ])('%s', check);
});

describe('functions', () => {
  it.each<[string, CellValue]>([
    ['=SUM(A1:A3)', 60],
    ['=sum(A1:C3)', 60],
    ['=SUM(A1:A2,A3,5)', 65],
    ['=SUM("5",TRUE,1)', 7],
    ['=SUM("abc",1)', { error: '#VALUE!' }],
    ['=SUM(B2,C1)', 0],
    ['=SUM(F1:F9)', 0],
    ['=AVG(A1:B3)', 20],
    ['=AVG(B1:B3)', { error: '#DIV/0!' }],
    ['=MIN(A1:A3,15)', 10],
    ['=MAX(A1:A3,15)', 30],
    ['=MAX(0-5,0-3)', -3],
    ['=MIN(B1:B3)', 0],
    ['=COUNT(A1:D3)', 4],
    ['=COUNT("abc","5",1/0)', 1],
    ['=IF(A1>5,"yes","no")', 'yes'],
    ['=IF(A1>50,"yes","no")', 'no'],
    ['=IF(FALSE,1)', false],
    ['=IF(C2,1,2)', 2],
    ['=IF(TRUE,1,1/0)', 1],
    ['=IF(FALSE,1/0,2)', 2],
    ['=IF("true",1,2)', 1],
    ['=IF("maybe",1,2)', { error: '#VALUE!' }],
    ['=CONCAT("a",1,A1:B2)', 'a110Rent205'],
  ])('%s', check);

  it.each<[string, CellValue]>([
    ['=ROUND(2.5)', 3],
    ['=ROUND(0-2.5)', -3],
    ['=ROUND(1.005,2)', 1.01],
    ['=ROUND(1234.5,0-2)', 1200],
    ['=ROUND(0.0000004,7)', 0.0000004],
    ['=ROUND(0-0.4)', 0],
    ['=ROUND(1.234,1.9)', 1.2],
    ['=ROUND(1.5,400)', 1.5],
    ['=ROUND(1.5,0-400)', 0],
  ])('%s', check);

  it.each(['=SUM()', '=COUNT()', '=CONCAT()', '=IF(1)', '=IF(1,2,3,4)', '=ROUND(1,2,3)'])(
    '%s has a wrong number of arguments',
    (content) => {
      check(content, { error: '#VALUE!' });
    },
  );
});

describe('heavy formulas', () => {
  it('sums a full column without running out of stack', () => {
    const rows = Array.from({ length: 100_000 }, (): CellValue[] => [1]);

    expect(calculate('=SUM(A1:A100000)', rows)).toBe(100_000);
    expect(calculate('=MAX(A1:A100000)', rows)).toBe(1);
  });

  it.each([
    ['+1', 1000],
    ['^1', 1],
  ])('computes a formula filled with %s', (part, expected) => {
    const terms = part.repeat((FORMULA_MAX_LENGTH - 2) / part.length);

    expect(calculate(`=1${terms}`)).toBe(expected);
  });

  it('stops text from growing without a limit', () => {
    const rows = [['a'.repeat(TEXT_MAX_LENGTH / 2), 'a'.repeat(TEXT_MAX_LENGTH)]];

    expect(calculate('=A1&A1', rows)).toHaveLength(TEXT_MAX_LENGTH);
    expect(calculate('=B1&"a"', rows)).toEqual({ error: '#VALUE!' });
    expect(calculate('=CONCAT(A1:B1)', rows)).toEqual({ error: '#VALUE!' });
  });
});
