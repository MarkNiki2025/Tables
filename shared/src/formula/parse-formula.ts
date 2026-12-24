import type { BinaryOperator, FormulaNode } from './ast.js';
import { FormulaProblemError, type FormulaProblem } from './errors.js';
import { FORMULA_MAX_LENGTH, FORMULA_MAX_NESTING } from './limits.js';
import { isReference, parseReference, type CellAddress } from './references.js';
import { readTokens, type Token } from './tokens.js';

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
const LOWEST_PRECEDENCE = 1;

export function parseFormula(content: string): ParsedFormula {
  try {
    return { ok: true, formula: new Parser(content).parse() };
  } catch (failure) {
    if (failure instanceof FormulaProblemError) return { ok: false, problem: failure.problem };
    throw failure;
  }
}

class Parser {
  private readonly tokens: Token[];
  private index = 0;
  private nesting = 0;

  constructor(content: string) {
    if (content.length > FORMULA_MAX_LENGTH) {
      throw new FormulaProblemError({ code: 'FORMULA_TOO_LONG' });
    }
    if (!content.startsWith('=')) throw syntaxProblem(0);
    this.tokens = readTokens(content, 1);
  }

  parse(): FormulaNode {
    const formula = this.parseBinary(LOWEST_PRECEDENCE);
    if (this.current.type !== 'end') throw syntaxProblem(this.current.position);
    return formula;
  }

  private get current(): Token {
    const token = this.tokens[this.index];
    if (!token) throw new Error('Read past the end of the formula');
    return token;
  }

  private parseBinary(lowest: number): FormulaNode {
    let left = this.parseSigned();
    let operator = this.binaryOperator();

    while (operator && PRECEDENCE[operator] >= lowest) {
      this.index += 1;
      const isRightAssociative = operator === '^';
      const right = this.parseBinary(PRECEDENCE[operator] + (isRightAssociative ? 0 : 1));
      left = { type: 'binary', operator, left, right };
      operator = this.binaryOperator();
    }

    return left;
  }

  private binaryOperator(): BinaryOperator | null {
    const token = this.current;
    return token.type === 'symbol' && isBinaryOperator(token.value) ? token.value : null;
  }

  private parseSigned(): FormulaNode {
    let isNegative = false;
    let hasMinus = false;
    while (this.isSymbol('-') || this.isSymbol('+')) {
      if (this.isSymbol('-')) {
        isNegative = !isNegative;
        hasMinus = true;
      }
      this.index += 1;
    }

    const operand = this.parseOperand();
    if (!hasMinus) return operand;
    const negated: FormulaNode = { type: 'negate', operand };
    return isNegative ? negated : { type: 'negate', operand: negated };
  }

  private parseOperand(): FormulaNode {
    const token = this.current;
    this.index += 1;

    switch (token.type) {
      case 'number':
        return { type: 'number', value: token.value };
      case 'text':
        return { type: 'text', value: token.value };
      case 'error':
        return { type: 'error', value: token.value };
      case 'word':
        return this.parseWord(token.value);
      case 'symbol':
        if (token.value === '(') return this.parseGroup();
        break;
      case 'end':
        break;
    }
    throw syntaxProblem(token.position);
  }

  private parseGroup(): FormulaNode {
    this.enterNesting();
    const formula = this.parseBinary(LOWEST_PRECEDENCE);
    this.leaveNesting();
    return formula;
  }

  private parseWord(word: string): FormulaNode {
    const name = word.toUpperCase();
    if (this.isSymbol('(')) {
      this.index += 1;
      return { type: 'call', name, arguments: this.parseArguments() };
    }
    if (isReference(word)) return this.parseCellOrRange(word);
    if (name === 'TRUE' || name === 'FALSE') return { type: 'boolean', value: name === 'TRUE' };
    return { type: 'error', value: '#NAME?' };
  }

  private parseArguments(): FormulaNode[] {
    this.enterNesting();
    const parsed: FormulaNode[] = [];

    if (!this.isSymbol(')')) {
      parsed.push(this.parseArgument());
      while (this.isSymbol(',')) {
        this.index += 1;
        parsed.push(this.parseArgument());
      }
    }

    this.leaveNesting();
    return parsed;
  }

  private parseArgument(): FormulaNode {
    if (this.isSymbol(',') || this.isSymbol(')')) return { type: 'blank' };
    return this.parseBinary(LOWEST_PRECEDENCE);
  }

  private parseCellOrRange(word: string): FormulaNode {
    const start = parseReference(word);
    if (!this.isSymbol(':')) {
      return start ? { type: 'cell', address: start } : { type: 'error', value: '#REF!' };
    }

    this.index += 1;
    const token = this.current;
    if (token.type !== 'word' || !isReference(token.value)) throw syntaxProblem(token.position);
    this.index += 1;
    const end = parseReference(token.value);
    return start && end ? toRange(start, end) : { type: 'error', value: '#REF!' };
  }

  private enterNesting() {
    this.nesting += 1;
    if (this.nesting > FORMULA_MAX_NESTING) {
      throw new FormulaProblemError({ code: 'FORMULA_TOO_DEEP' });
    }
  }

  private leaveNesting() {
    if (!this.isSymbol(')')) throw syntaxProblem(this.current.position);
    this.index += 1;
    this.nesting -= 1;
  }

  private isSymbol(symbol: string): boolean {
    const token = this.current;
    return token.type === 'symbol' && token.value === symbol;
  }
}

function toRange(start: CellAddress, end: CellAddress): FormulaNode {
  return {
    type: 'range',
    from: { row: Math.min(start.row, end.row), column: Math.min(start.column, end.column) },
    to: { row: Math.max(start.row, end.row), column: Math.max(start.column, end.column) },
  };
}

function isBinaryOperator(symbol: string): symbol is BinaryOperator {
  return Object.hasOwn(PRECEDENCE, symbol);
}

function syntaxProblem(position: number): FormulaProblemError {
  return new FormulaProblemError({ code: 'FORMULA_SYNTAX', position });
}
