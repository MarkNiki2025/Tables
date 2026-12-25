import type { FormulaNode } from '../formula/ast.js';
import { callFunction, type CellReader } from './functions.js';
import { applyOperator, negate } from './operators.js';
import type { CellValue } from './values.js';

export function evaluateFormula(formula: FormulaNode, cells: CellReader): CellValue {
  const evaluate = (node: FormulaNode): CellValue => {
    switch (node.type) {
      case 'number':
      case 'text':
      case 'boolean':
        return node.value;
      case 'error':
        return { error: node.value };
      case 'blank':
        return null;
      case 'cell':
        return cells.valueAt(node.address);
      case 'range':
        return { error: '#VALUE!' };
      case 'negate':
        return negate(evaluate(node.operand));
      case 'binary':
        return applyOperator(node.operator, evaluate(node.left), evaluate(node.right));
      case 'call':
        return callFunction(node.name, node.arguments, { cells, evaluate });
    }
  };

  return evaluate(formula);
}
