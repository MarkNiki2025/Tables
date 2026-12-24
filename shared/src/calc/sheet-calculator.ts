import type { CellContent } from '../contracts/operation.js';
import type { FormulaNode } from '../formula/ast.js';
import { parseFormula } from '../formula/parse-formula.js';
import type { CellAddress } from '../formula/references.js';
import { calculationOrder } from './calculation-order.js';
import { Dependents } from './dependents.js';
import { evaluateFormula } from './evaluate-formula.js';
import type { CellReader } from './functions.js';
import { referencesOf } from './references-of.js';
import { keyOf, SheetCells, type SheetCell } from './sheet-cells.js';
import { isError, readTypedValue, type CellValue } from './values.js';

export interface CalculatedCell extends CellAddress {
  value: CellValue;
}

export class SheetCalculator {
  private readonly cells = new SheetCells();
  private readonly dependents = new Dependents();
  private readonly reader: CellReader;

  constructor(private readonly rowCount: number) {
    this.reader = {
      valueAt: (address) => this.readCell(address),
      filledValues: (from, to) => this.readRange(from, to),
    };
  }

  valueAt(address: CellAddress): CellValue {
    return this.cells.get(address)?.value ?? null;
  }

  update(contents: CellContent[]): CalculatedCell[] {
    const previousValues = new Map<SheetCell, CellValue>();
    const latest = new Map(contents.map((content) => [keyOf(content), content]));
    const written = [...latest.values()].map((content) => {
      const previous = this.valueAt(content);
      const cell = this.write(content);
      previousValues.set(cell, previous);
      return cell;
    });

    const affected = this.dependents.affectedBy(written);
    for (const cell of affected) {
      if (!previousValues.has(cell)) previousValues.set(cell, cell.value);
    }
    this.calculate(affected);

    return [...previousValues]
      .filter(([cell, previous]) => !isSameValue(cell.value, previous))
      .map(([{ address, value }]) => ({ ...address, value }));
  }

  private write({ row, column, content }: CellContent): SheetCell {
    const address = { row, column };
    const replaced = this.cells.get(address);
    if (replaced?.formula) this.dependents.remove(replaced);

    const cell: SheetCell = { address, ...readContent(content) };
    if (content === '') this.cells.delete(address);
    else this.cells.set(cell);
    if (cell.formula) this.dependents.add(cell, referencesOf(cell.formula));
    return cell;
  }

  private calculate(affected: Set<SheetCell>): void {
    const steps = calculationOrder(affected, (cell) => this.affectedSources(cell, affected));
    for (const { items, isCycle } of steps) {
      for (const cell of items) {
        if (isCycle) cell.value = { error: '#CYCLE!' };
        else if (cell.formula) cell.value = evaluateFormula(cell.formula, this.reader);
      }
    }
  }

  private *affectedSources(cell: SheetCell, affected: Set<SheetCell>): Generator<SheetCell> {
    const { cells, ranges } = this.dependents.referencesOf(cell);
    for (const address of cells) {
      const source = this.cells.get(address);
      if (source && affected.has(source)) yield source;
    }
    for (const range of ranges) {
      for (const source of this.cells.formulasIn(range)) if (affected.has(source)) yield source;
    }
  }

  private readCell(address: CellAddress): CellValue {
    return address.row < this.rowCount ? this.valueAt(address) : { error: '#REF!' };
  }

  private readRange(from: CellAddress, to: CellAddress): CellValue[] {
    return to.row < this.rowCount ? this.cells.valuesIn({ from, to }) : [{ error: '#REF!' }];
  }
}

function readContent(content: string): { formula: FormulaNode | null; value: CellValue } {
  if (!content.startsWith('=')) return { formula: null, value: readTypedValue(content) };
  const parsed = parseFormula(content);
  return parsed.ok
    ? { formula: parsed.formula, value: null }
    : { formula: null, value: { error: '#VALUE!' } };
}

function isSameValue(one: CellValue, other: CellValue): boolean {
  return isError(one) && isError(other) ? one.error === other.error : one === other;
}
