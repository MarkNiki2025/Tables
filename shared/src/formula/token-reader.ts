import { syntaxProblem } from './errors.js';
import type { Token } from './tokens.js';

export class TokenReader {
  private index = 0;

  constructor(private readonly tokens: Token[]) {}

  peek(): Token {
    const token = this.tokens[this.index];
    if (!token) throw new Error('Read past the end of the formula');
    return token;
  }

  next(): Token {
    const token = this.peek();
    this.index += 1;
    return token;
  }

  isAt(symbol: string): boolean {
    const token = this.peek();
    return token.type === 'symbol' && token.value === symbol;
  }

  takeIf(symbol: string): boolean {
    if (!this.isAt(symbol)) return false;
    this.next();
    return true;
  }

  expect(symbol: string): void {
    if (!this.takeIf(symbol)) throw syntaxProblem(this.peek().position);
  }

  expectEnd(): void {
    const token = this.peek();
    if (token.type !== 'end') throw syntaxProblem(token.position);
  }
}
