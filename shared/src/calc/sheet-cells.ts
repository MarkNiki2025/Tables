import { COLUMN_COUNT } from '../document/limits.js';
import type { FormulaNode } from '../formula/ast.js';
import type { CellAddress } from '../formula/references.js';
import type { CellValue } from './values.js';

export interface CellRange {
  from: CellAddress;
  to: CellAddress;
}

export interface SheetCell {
  address: CellAddress;
  formula: FormulaNode | null;
  value: CellValue;
}

export type CellKey = number;

export function keyOf({ row, column }: CellAddress): CellKey {
  return row * COLUMN_COUNT + column;
}

export class SheetCells {
  private readonly rows: ((SheetCell | undefined)[] | undefined)[] = [];
  private readonly formulaColumns = Array.from(
    { length: COLUMN_COUNT },
    () => new Map<number, SheetCell>(),
  );

  get({ row, column }: CellAddress): SheetCell | undefined {
    return this.rows[row]?.[column];
  }

  set(cell: SheetCell): void {
    const { row, column } = cell.address;
    const cells = (this.rows[row] ??= []);
    cells[column] = cell;

    if (cell.formula) this.formulaColumns[column]?.set(row, cell);
    else this.formulaColumns[column]?.delete(row);
  }

  delete({ row, column }: CellAddress): void {
    this.formulaColumns[column]?.delete(row);
    const cells = this.rows[row];
    if (cells) cells[column] = undefined;
  }

  valuesIn({ from, to }: CellRange): CellValue[] {
    const values: CellValue[] = [];
    const lastRow = Math.min(to.row, this.rows.length - 1);
    for (let row = from.row; row <= lastRow; row += 1) {
      const cells = this.rows[row];
      if (!cells) continue;
      for (let column = from.column; column <= to.column; column += 1) {
        const cell = cells[column];
        if (cell) values.push(cell.value);
      }
    }
    return values;
  }

  *formulasIn({ from, to }: CellRange): Generator<SheetCell> {
    for (const formulas of this.formulaColumns.slice(from.column, to.column + 1)) {
      if (formulas.size < to.row - from.row) {
        for (const [row, cell] of formulas) if (row >= from.row && row <= to.row) yield cell;
      } else {
        for (let row = from.row; row <= to.row; row += 1) {
          const cell = formulas.get(row);
          if (cell) yield cell;
        }
      }
    }
  }
}
