import type { BinaryOperator, FormulaNode } from './ast.js';
import { FormulaProblemError, syntaxProblem, type FormulaProblem } from './errors.js';
import { FORMULA_MAX_LENGTH, FORMULA_MAX_NESTING } from './limits.js';
import { isReference, parseReference, type CellAddress } from './references.js';
import { TokenReader } from './token-reader.js';
import { readTokens } from './tokens.js';

export type ParsedFormula =
  { ok: true; formula: FormulaNode } | { ok: false; problem: FormulaProblem };

const PRECEDENCE: Record<BinaryOperator, number> = {
  '=': 1,
  '<>': 1,
  '<': 1,
  '>': 1,
  '<=': 1,
  '>=': 1,
  '&': 2,
  '+': 3,
  '-': 3,
  '*': 4,
  '/': 4,
  '^': 5,
};
const ANY_PRECEDENCE = 1;

export function parseFormula(content: string): ParsedFormula {
  try {
    if (content.length > FORMULA_MAX_LENGTH) {
      throw new FormulaProblemError({ code: 'FORMULA_TOO_LONG' });
    }
    if (!content.startsWith('=')) throw syntaxProblem(0);

    const reader = new TokenReader(readTokens(content, 1));
    return { ok: true, formula: new FormulaParser(reader).parse() };
  } catch (failure) {
    if (failure instanceof FormulaProblemError) return { ok: false, problem: failure.problem };
    throw failure;
  }
}

class FormulaParser {
  private openParentheses = 0;

  constructor(private readonly reader: TokenReader) {}

  parse(): FormulaNode {
    const formula = this.parseExpression();
    this.reader.expectEnd();
    return formula;
  }

  private parseExpression(lowestPrecedence = ANY_PRECEDENCE): FormulaNode {
    let left = this.parseSignedValue();
    let operator = this.peekOperator();

    while (operator && PRECEDENCE[operator] >= lowestPrecedence) {
      this.reader.next();
      const right = this.parseExpression(lowestPrecedenceAfter(operator));
      left = { type: 'binary', operator, left, right };
      operator = this.peekOperator();
    }

    return left;
  }

  private peekOperator(): BinaryOperator | null {
    const token = this.reader.peek();
    return token.type === 'symbol' && isBinaryOperator(token.value) ? token.value : null;
  }

  private parseSignedValue(): FormulaNode {
    let minuses = 0;
    while (this.reader.isAt('-') || this.reader.isAt('+')) {
      if (this.reader.isAt('-')) minuses += 1;
      this.reader.next();
    }

    const value = this.parseValue();
    if (minuses === 0) return value;
    const negated: FormulaNode = { type: 'negate', operand: value };
    return minuses % 2 === 1 ? negated : { type: 'negate', operand: negated };
  }

  private parseValue(): FormulaNode {
    if (this.reader.isAt('(')) return this.parseParentheses();

    const token = this.reader.next();
    switch (token.type) {
      case 'number':
        return { type: 'number', value: token.value };
      case 'text':
        return { type: 'text', value: token.value };
      case 'error':
        return { type: 'error', value: token.value };
      case 'word':
        return this.parseName(token.value);
      default:
        throw syntaxProblem(token.position);
    }
  }

  private parseParentheses(): FormulaNode {
    this.openParenthesis();
    const expression = this.parseExpression();
    this.closeParenthesis();
    return expression;
  }

  private parseName(word: string): FormulaNode {
    const name = word.toUpperCase();
    if (this.reader.isAt('(')) return this.parseFunctionCall(name);
    if (isReference(word)) return this.parseCellOrRange(word);
    if (name === 'TRUE' || name === 'FALSE') return { type: 'boolean', value: name === 'TRUE' };
    return { type: 'error', value: '#NAME?' };
  }

  private parseFunctionCall(name: string): FormulaNode {
    const parameters: FormulaNode[] = [];

    this.openParenthesis();
    if (!this.reader.isAt(')')) {
      do parameters.push(this.parseArgument());
      while (this.reader.takeIf(','));
    }
    this.closeParenthesis();

    return { type: 'call', name, arguments: parameters };
  }

  private parseArgument(): FormulaNode {
    const isOmitted = this.reader.isAt(',') || this.reader.isAt(')');
    return isOmitted ? { type: 'blank' } : this.parseExpression();
  }

  private parseCellOrRange(word: string): FormulaNode {
    const start = parseReference(word);
    if (!this.reader.takeIf(':')) {
      return start ? { type: 'cell', address: start } : { type: 'error', value: '#REF!' };
    }

    const token = this.reader.next();
    if (token.type !== 'word' || !isReference(token.value)) throw syntaxProblem(token.position);
    const end = parseReference(token.value);
    return start && end ? toRange(start, end) : { type: 'error', value: '#REF!' };
  }

  private openParenthesis(): void {
    this.reader.expect('(');
    this.openParentheses += 1;
    if (this.openParentheses > FORMULA_MAX_NESTING) {
      throw new FormulaProblemError({ code: 'FORMULA_TOO_DEEP' });
    }
  }

  private closeParenthesis(): void {
    this.reader.expect(')');
    this.openParentheses -= 1;
  }
}

function lowestPrecedenceAfter(operator: BinaryOperator): number {
  const groupsFromRightToLeft = operator === '^';
  return groupsFromRightToLeft ? PRECEDENCE[operator] : PRECEDENCE[operator] + 1;
}

function isBinaryOperator(symbol: string): symbol is BinaryOperator {
  return Object.hasOwn(PRECEDENCE, symbol);
}

function toRange(start: CellAddress, end: CellAddress): FormulaNode {
  return {
    type: 'range',
    from: { row: Math.min(start.row, end.row), column: Math.min(start.column, end.column) },
    to: { row: Math.max(start.row, end.row), column: Math.max(start.column, end.column) },
  };
}
