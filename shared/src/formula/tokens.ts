import { CELL_ERRORS, FormulaProblemError, type CellError } from './errors.js';

export type Token = { position: number } & (
  | { type: 'number'; value: number }
  | { type: 'text'; value: string }
  | { type: 'error'; value: CellError }
  | { type: 'word'; value: string }
  | { type: 'symbol'; value: string }
  | { type: 'end' }
);

const TOKEN =
  /(?<number>(?:\d+(?:\.\d*)?|\.\d+)(?:E[+-]?\d+)?)|(?<text>"(?:[^"]|"")*")|(?<error>#[A-Z]+(?:\/0)?[!?])|(?<word>\$?[\p{L}_][\p{L}\p{N}_.$]*)|(?<symbol><>|<=|>=|[-+*/^&=<>(),:])/iuy;
const SPACES = /\s*/y;

export function readTokens(formula: string, start: number): Token[] {
  const tokens: Token[] = [];
  let position = skipSpaces(formula, start);

  while (position < formula.length) {
    TOKEN.lastIndex = position;
    const match = TOKEN.exec(formula);
    if (!match) throw new FormulaProblemError({ code: 'FORMULA_SYNTAX', position });
    tokens.push(toToken(match.groups ?? {}, position));
    position = skipSpaces(formula, position + match[0].length);
  }

  tokens.push({ type: 'end', position: formula.length });
  return tokens;
}

function skipSpaces(formula: string, position: number): number {
  SPACES.lastIndex = position;
  return position + (SPACES.exec(formula)?.[0].length ?? 0);
}

function toToken(groups: Record<string, string | undefined>, position: number): Token {
  const { number, text, error, word, symbol = '' } = groups;
  if (number !== undefined) return { type: 'number', value: toNumber(number, position), position };
  if (text !== undefined) {
    return { type: 'text', value: text.slice(1, -1).replaceAll('""', '"'), position };
  }
  if (error !== undefined) return { type: 'error', value: toCellError(error, position), position };
  if (word !== undefined) return { type: 'word', value: word, position };
  return { type: 'symbol', value: symbol, position };
}

function toNumber(source: string, position: number): number {
  const value = Number(source);
  if (!Number.isFinite(value)) throw new FormulaProblemError({ code: 'FORMULA_SYNTAX', position });
  return value;
}

function toCellError(source: string, position: number): CellError {
  const error = CELL_ERRORS.find((known) => known === source.toUpperCase());
  if (!error) throw new FormulaProblemError({ code: 'FORMULA_SYNTAX', position });
  return error;
}
