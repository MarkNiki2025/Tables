import { expect, it } from 'vitest';
import { parseFormula } from '../../formula/parse-formula.js';
import { Dependents } from '../dependents.js';
import { referencesOf } from '../references-of.js';
import type { SheetCell } from '../sheet-cells.js';

function formulaCell(row: number, content: string): SheetCell {
  const parsed = parseFormula(content);
  if (!parsed.ok) throw new Error(content);
  return { address: { row, column: 1 }, formula: parsed.formula, value: null };
}

it('collects only the formulas that depend on a changed cell', () => {
  const direct = formulaCell(0, '=A1+1');
  const throughRange = formulaCell(1, '=SUM(B1:B1)');
  const unrelated = formulaCell(2, '=A2');
  const unrelatedRange = formulaCell(3, '=SUM(A2:A9)');
  const dependents = new Dependents();
  for (const cell of [direct, throughRange, unrelated, unrelatedRange]) {
    if (cell.formula) dependents.add(cell, referencesOf(cell.formula));
  }

  const changed: SheetCell = { address: { row: 0, column: 0 }, formula: null, value: 5 };

  expect(dependents.affectedBy([changed])).toEqual(new Set([direct, throughRange]));
});
