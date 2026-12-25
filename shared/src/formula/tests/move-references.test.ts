import { describe, expect, it } from 'vitest';
import { followMovedCells, shiftReferences } from '../move-references.js';
import { parseFormula } from '../parse-formula.js';

describe('shiftReferences', () => {
  const downAndRight = { rows: 2, columns: 1 };

  it.each([
    ['=A1+B2', '=B3+C4'],
    ['=$A1+A$1+$A$1', '=$A3+B$1+$A$1'],
    ['=SUM(A1:B2,C3)*2', '=SUM(B3:C4,D5)*2'],
    ['=SUM($A$1:A5)', '=SUM($A$1:B7)'],
    ['= a1 + 1.5', '= B3 + 1.5'],
    ['=CONCAT("A1 ""A1""",A1)', '=CONCAT("A1 ""A1""",B3)'],
    ['=A1(A1)', '=A1(B3)'],
    ['=AA1+Rate+A100001', '=AA1+Rate+A100001'],
    ['=1E3+#REF!', '=1E3+#REF!'],
    ['A1', 'A1'],
    ['', ''],
  ])('turns %s into %s', (content, shifted) => {
    expect(shiftReferences(content, downAndRight)).toBe(shifted);
  });

  it.each([
    ['=A2+1', { rows: -2, columns: 0 }, '=#REF!+1'],
    ['=A2+1', { rows: 0, columns: -1 }, '=#REF!+1'],
    ['=Z1', { rows: 0, columns: 1 }, '=#REF!'],
    ['=A100000', { rows: 1, columns: 0 }, '=#REF!'],
    ['=SUM(A1:B3)', { rows: -1, columns: 0 }, '=SUM(#REF!)'],
    ['=SUM(A$1:B3)', { rows: -1, columns: 0 }, '=SUM(A$1:B2)'],
  ])('shifts %s by %o into %s', (content, offset, shifted) => {
    expect(shiftReferences(content, offset)).toBe(shifted);
    expect(parseFormula(shifted).ok).toBe(true);
  });
});

describe('followMovedCells', () => {
  const block = { from: { row: 0, column: 0 }, to: { row: 2, column: 1 } };
  const offset = { rows: 10, columns: 3 };

  it.each([
    ['a cell inside the block', '=A1*2', '=D11*2'],
    ['a fixed reference as well', '=$A$1+B$3', '=$D$11+E$13'],
    ['a range inside the block', '=SUM(A1:B3)', '=SUM(D11:E13)'],
    ['a range written from its last corner', '=SUM(B3:A1)', '=SUM(E13:D11)'],
    ['only the references inside', '=A1+C1+A4', '=D11+C1+A4'],
  ])('follows %s', (_, content, followed) => {
    expect(followMovedCells(content, block, offset)).toBe(followed);
  });

  it.each([
    ['a range that is only partly inside', '=SUM(A1:A5)'],
    ['a range around the block', '=SUM(A1:C9)'],
    ['how an unaffected formula is written', '= sum( c4 : d5 )'],
    ['text that looks like a reference', '=CONCAT("A1",C1)'],
    ['a cell that is not a formula', 'A1'],
  ])('keeps %s', (_, content) => {
    expect(followMovedCells(content, block, offset)).toBe(content);
  });

  it('gives #REF! for a cell moved off the sheet', () => {
    expect(followMovedCells('=A1', block, { rows: 0, columns: 26 })).toBe('=#REF!');
  });
});
