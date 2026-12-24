import type { CellError } from './errors.js';
import type { CellAddress } from './references.js';

export type BinaryOperator =
  '=' | '<>' | '<' | '>' | '<=' | '>=' | '&' | '+' | '-' | '*' | '/' | '^';

export type FormulaNode =
  | { type: 'number'; value: number }
  | { type: 'text'; value: string }
  | { type: 'boolean'; value: boolean }
  | { type: 'error'; value: CellError }
  | { type: 'blank' }
  | { type: 'cell'; address: CellAddress }
  | { type: 'range'; from: CellAddress; to: CellAddress }
  | { type: 'negate'; operand: FormulaNode }
  | { type: 'binary'; operator: BinaryOperator; left: FormulaNode; right: FormulaNode }
  | { type: 'call'; name: string; arguments: FormulaNode[] };
