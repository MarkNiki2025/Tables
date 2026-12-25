import type { CellAddress } from '../formula/references.js';
import type { FormulaReferences } from './references-of.js';
import { keyOf, type CellKey, type CellRange, type SheetCell } from './sheet-cells.js';

interface RangeDependents {
  range: CellRange;
  formulas: Set<SheetCell>;
}

export class Dependents {
  private readonly ofCells = new Map<CellKey, Set<SheetCell>>();
  private readonly ofRanges = new Map<string, RangeDependents>();
  private readonly references = new Map<SheetCell, FormulaReferences>();

  add(formula: SheetCell, references: FormulaReferences): void {
    this.references.set(formula, references);

    for (const address of references.cells) {
      const formulas = this.ofCells.get(keyOf(address)) ?? new Set();
      this.ofCells.set(keyOf(address), formulas.add(formula));
    }
    for (const range of references.ranges) {
      const entry = this.ofRanges.get(rangeKey(range)) ?? { range, formulas: new Set() };
      entry.formulas.add(formula);
      this.ofRanges.set(rangeKey(range), entry);
    }
  }

  remove(formula: SheetCell): void {
    const { cells, ranges } = this.referencesOf(formula);
    this.references.delete(formula);

    for (const address of cells) {
      const formulas = this.ofCells.get(keyOf(address));
      formulas?.delete(formula);
      if (formulas?.size === 0) this.ofCells.delete(keyOf(address));
    }
    for (const range of ranges) {
      const entry = this.ofRanges.get(rangeKey(range));
      entry?.formulas.delete(formula);
      if (entry?.formulas.size === 0) this.ofRanges.delete(rangeKey(range));
    }
  }

  referencesOf(formula: SheetCell): FormulaReferences {
    return this.references.get(formula) ?? { cells: [], ranges: [] };
  }

  affectedBy(changed: SheetCell[]): Set<SheetCell> {
    const affected = new Set(changed.filter(({ formula }) => formula !== null));
    const waiting = [...changed];
    const untouchedRanges = new Set(this.ofRanges.values());

    const addAll = (formulas: Iterable<SheetCell>) => {
      for (const formula of formulas) {
        if (affected.has(formula)) continue;
        affected.add(formula);
        waiting.push(formula);
      }
    };

    while (affected.size < this.references.size) {
      const cell = waiting.pop();
      if (!cell) break;
      addAll(this.ofCells.get(keyOf(cell.address)) ?? []);
      for (const entry of untouchedRanges) {
        if (!isInside(cell.address, entry.range)) continue;
        untouchedRanges.delete(entry);
        addAll(entry.formulas);
      }
    }

    return affected;
  }
}

function rangeKey({ from, to }: CellRange): string {
  return `${keyOf(from)}:${keyOf(to)}`;
}

function isInside({ row, column }: CellAddress, { from, to }: CellRange): boolean {
  return row >= from.row && row <= to.row && column >= from.column && column <= to.column;
}
