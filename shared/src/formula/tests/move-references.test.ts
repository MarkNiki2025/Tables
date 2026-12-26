import { describe, expect, it } from 'vitest';
import { followMovedCells, followStructureChange, shiftReferences } from '../move-references.js';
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

describe('followStructureChange', () => {
  const insertRows = { type: 'INSERT_ROWS', at: 4, count: 2 } as const;
  const deleteRows = { type: 'DELETE_ROWS', at: 4, count: 2 } as const;
  const insertColumns = { type: 'INSERT_COLUMNS', at: 1, count: 1 } as const;
  const deleteColumns = { type: 'DELETE_COLUMNS', at: 1, count: 1 } as const;

  it.each([
    ['a cell at an inserted row', insertRows, '=A4+A5+$A$5', '=A4+A7+$A$7'],
    ['a row inserted inside a range', insertRows, '=SUM(A1:A5)', '=SUM(A1:A7)'],
    ['a row inserted right before a range', insertRows, '=SUM(A5:B9)', '=SUM(A7:B11)'],
    ['a row inserted right after a range', insertRows, '=SUM(A1:A4)', '=SUM(A1:A4)'],
    ['a range cut at the edge', insertRows, '=SUM(A9:A100000)', '=SUM(A11:A100000)'],
    ['a cell pushed past the edge', insertRows, '=A99999', '=#REF!'],
    ['a deleted cell', deleteRows, '=$A$5+A6+A7', '=#REF!+#REF!+A5'],
    ['a range that loses its end', deleteRows, '=SUM(A1:A5)', '=SUM(A1:A4)'],
    ['a range that loses its start', deleteRows, '=SUM(A6:A9)', '=SUM(A5:A7)'],
    ['a range around deleted rows', deleteRows, '=SUM(A1:A9)', '=SUM(A1:A7)'],
    ['a fully deleted range', deleteRows, '=SUM(A5:B6)', '=SUM(#REF!)'],
    ['a reversed range', deleteRows, '=SUM(B9:A5)', '=SUM(B7:A5)'],
    ['a column insert', insertColumns, '=A1+$B1+SUM(A1:C1)+Z1', '=A1+$C1+SUM(A1:D1)+#REF!'],
    ['a column delete', deleteColumns, '=A1+B1+C$1+SUM(A1:B1)', '=A1+#REF!+B$1+SUM(A1:A1)'],
    [
      'what only looks like a reference',
      insertRows,
      '=CONCAT("A5",A5(A5))',
      '=CONCAT("A5",A5(A7))',
    ],
    ['plain text', insertRows, 'A5', 'A5'],
  ])('follows %s', (_name, change, content, expected) => {
    expect(followStructureChange(content, change)).toBe(expected);
  });

  it('gives back the same formula when the inserted lines are deleted again', () => {
    const formula = '=SUM($A$1:B9)+A5*IF(C4>1,Y1,B$5:A2)';
    const inserted = followStructureChange(formula, insertRows);

    expect(followStructureChange(inserted, deleteRows)).toBe(formula);
  });
});
