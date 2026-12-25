import type { FormulaNode } from '../formula/ast.js';
import type { CellAddress } from '../formula/references.js';
import type { CellRange } from './sheet-cells.js';

export interface FormulaReferences {
  cells: CellAddress[];
  ranges: CellRange[];
}

export function referencesOf(formula: FormulaNode): FormulaReferences {
  const references: FormulaReferences = { cells: [], ranges: [] };
  const waiting = [formula];

  for (let node = waiting.pop(); node; node = waiting.pop()) {
    if (node.type === 'cell') references.cells.push(node.address);
    else if (node.type === 'range') references.ranges.push({ from: node.from, to: node.to });
    else if (node.type === 'negate') waiting.push(node.operand);
    else if (node.type === 'binary') waiting.push(node.left, node.right);
    else if (node.type === 'call') waiting.push(...node.arguments);
  }

  return references;
}
