import { describe, expect, it } from 'vitest';
import type { FormulaNode } from '../ast.js';
import { FORMULA_MAX_LENGTH, FORMULA_MAX_NESTING } from '../limits.js';
import { parseFormula } from '../parse-formula.js';

function parse(content: string): FormulaNode {
  const parsed = parseFormula(content);
  if (!parsed.ok) throw new Error(`${content}: ${JSON.stringify(parsed.problem)}`);
  return parsed.formula;
}

function problemOf(content: string) {
  const parsed = parseFormula(content);
  return parsed.ok ? null : parsed.problem;
}

function show(node: FormulaNode): string {
  switch (node.type) {
    case 'negate':
      return `(-${show(node.operand)})`;
    case 'binary':
      return `(${show(node.left)}${node.operator}${show(node.right)})`;
    case 'number':
      return String(node.value);
    default:
      throw new Error(`Unexpected ${node.type}`);
  }
}

describe('operator precedence', () => {
  it.each([
    ['=1+2*3', '(1+(2*3))'],
    ['=(1+2)*3', '((1+2)*3)'],
    ['=2*3^2', '(2*(3^2))'],
    ['=10-4-3', '((10-4)-3)'],
    ['=100/10/5', '((100/10)/5)'],
    ['=-2^2', '((-2)^2)'],
    ['=2^-1', '(2^(-1))'],
    ['=2^3^2', '(2^(3^2))'],
    ['=2^3*4', '((2^3)*4)'],
    ['=5--3', '(5-(-3))'],
    ['=5-+3', '(5-3)'],
    ['=---3', '(-3)'],
    ['=1+2&3+4', '((1+2)&(3+4))'],
    ['=1&2=3&4', '((1&2)=(3&4))'],
    ['=1+1<=2*3', '((1+1)<=(2*3))'],
    ['=1<2=3', '((1<2)=3)'],
  ])('reads %s as %s', (content, expected) => {
    expect(show(parse(content))).toBe(expected);
  });
});

describe('values', () => {
  it.each<[string, FormulaNode]>([
    ['=1.5', { type: 'number', value: 1.5 }],
    ['=.5', { type: 'number', value: 0.5 }],
    ['=1.5e3', { type: 'number', value: 1500 }],
    ['="say ""hi"", (ok)"', { type: 'text', value: 'say "hi", (ok)' }],
    ['=""', { type: 'text', value: '' }],
    ['=true', { type: 'boolean', value: true }],
    ['=#REF!', { type: 'error', value: '#REF!' }],
    ['=#DIV/0!', { type: 'error', value: '#DIV/0!' }],
    ['=total', { type: 'error', value: '#NAME?' }],
  ])('reads %s', (content, expected) => {
    expect(parse(content)).toEqual(expected);
  });

  it('keeps the sign conversion of an even number of minuses', () => {
    const negated: FormulaNode = { type: 'negate', operand: { type: 'text', value: '3' } };

    expect(parse('=--"3"')).toEqual({ type: 'negate', operand: negated });
  });
});

describe('references', () => {
  it.each(['=B3', '=b3', '=$B$3', '=B$3', '= $B3 '])('reads %s as one cell', (content) => {
    expect(parse(content)).toEqual({ type: 'cell', address: { row: 2, column: 1 } });
  });

  it.each(['=A1:B5', '=B5:A1', '=A5:$B$1', '=a1 : b5'])('reads %s as one range', (content) => {
    expect(parse(content)).toEqual({
      type: 'range',
      from: { row: 0, column: 0 },
      to: { row: 4, column: 1 },
    });
  });

  it('reaches the last cell a sheet can have', () => {
    expect(parse('=Z100000')).toEqual({ type: 'cell', address: { row: 99_999, column: 25 } });
  });

  it.each(['=AA1', '=A100001', '=A1:ZZ999999', `=A${'9'.repeat(400)}`])(
    'turns %s outside the sheet into #REF!',
    (content) => {
      expect(parse(content)).toEqual({ type: 'error', value: '#REF!' });
    },
  );
});

describe('function calls', () => {
  it('reads nested calls and their arguments', () => {
    expect(parse('=if(A1>0, Sum(A1:A2, 3), "none")')).toEqual({
      type: 'call',
      name: 'IF',
      arguments: [
        {
          type: 'binary',
          operator: '>',
          left: { type: 'cell', address: { row: 0, column: 0 } },
          right: { type: 'number', value: 0 },
        },
        {
          type: 'call',
          name: 'SUM',
          arguments: [
            { type: 'range', from: { row: 0, column: 0 }, to: { row: 1, column: 0 } },
            { type: 'number', value: 3 },
          ],
        },
        { type: 'text', value: 'none' },
      ],
    });
  });

  it('keeps omitted arguments', () => {
    expect(parse('=IF(1,,)')).toEqual({
      type: 'call',
      name: 'IF',
      arguments: [{ type: 'number', value: 1 }, { type: 'blank' }, { type: 'blank' }],
    });
    expect(parse('=SUM()')).toEqual({ type: 'call', name: 'SUM', arguments: [] });
  });
});

describe('broken formulas', () => {
  it.each([
    ['=', 1],
    ['=1+', 3],
    ['=*2', 1],
    ['=1 2', 3],
    ['=(1+2', 5],
    ['=1)', 2],
    ['=SUM(1', 6],
    ['="open', 1],
    ['=A1:5', 4],
    ['=SUM(1;2)', 6],
    ['=1.2.3', 4],
    ['=1e999', 1],
    ['=#OOPS!', 1],
    ['1+2', 0],
  ])('reports where %s breaks', (content, position) => {
    expect(problemOf(content)).toEqual({ code: 'FORMULA_SYNTAX', position });
  });
});

describe('limits', () => {
  const nested = (levels: number) => `=${'('.repeat(levels)}1${')'.repeat(levels)}`;
  const nestedCalls = (levels: number) => `=${'SUM('.repeat(levels)}1${')'.repeat(levels)}`;

  it('accepts a formula of the maximum length and rejects a longer one', () => {
    const longest = `=${'1'.repeat(200)}${'+1'.repeat((FORMULA_MAX_LENGTH - 202) / 2)} `;

    expect(longest).toHaveLength(FORMULA_MAX_LENGTH);
    expect(problemOf(longest)).toBeNull();
    expect(problemOf(`${longest} `)).toEqual({ code: 'FORMULA_TOO_LONG' });
  });

  it.each([nested, nestedCalls])('accepts 64 nested levels and rejects 65', (build) => {
    expect(problemOf(build(FORMULA_MAX_NESTING))).toBeNull();
    expect(problemOf(build(FORMULA_MAX_NESTING + 1))).toEqual({ code: 'FORMULA_TOO_DEEP' });
  });

  it('does not count neighbouring groups as nesting', () => {
    expect(problemOf(`=${Array(100).fill('(1)').join('+')}`)).toBeNull();
  });

  it.each(['-', '1^', '1+', '"a"&'])('survives a formula filled with %s', (part) => {
    const filled = `=${part.repeat(Math.floor((FORMULA_MAX_LENGTH - 2) / part.length))}1`;

    expect(problemOf(filled)).toBeNull();
  });
});
