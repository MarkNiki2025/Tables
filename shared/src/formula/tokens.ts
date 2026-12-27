import { CELL_ERRORS, syntaxProblem, type CellError } from './errors.js';

export type Token = { position: number; end: number } & (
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

type ReadToken = (formula: string, position: number) => Token;

export function readTokens(formula: string, start: number): Token[] {
  return readTokensWith(readToken, formula, start);
}

export function readUnfinishedTokens(formula: string, start: number): Token[] {
  return readTokensWith(readUnfinishedToken, formula, start);
}

function readTokensWith(read: ReadToken, formula: string, start: number): Token[] {
  const tokens: Token[] = [];
  let position = skipSpaces(formula, start);

  while (position < formula.length) {
    const token = read(formula, position);
    tokens.push(token);
    position = skipSpaces(formula, token.end);
  }

  tokens.push({ type: 'end', position: formula.length, end: formula.length });
  return tokens;
}

function readToken(formula: string, position: number): Token {
  const match = matchToken(formula, position);
  if (!match) throw syntaxProblem(position);
  return toToken(match.groups ?? {}, position, position + match[0].length);
}

function readUnfinishedToken(formula: string, position: number): Token {
  try {
    return readToken(formula, position);
  } catch {
    if (formula.charAt(position) === '"') {
      return { type: 'text', value: formula.slice(position + 1), position, end: formula.length };
    }
    const value = matchToken(formula, position)?.[0] ?? formula.charAt(position);
    return { type: 'symbol', value, position, end: position + value.length };
  }
}

function matchToken(formula: string, position: number): RegExpExecArray | null {
  TOKEN.lastIndex = position;
  return TOKEN.exec(formula);
}

function skipSpaces(formula: string, position: number): number {
  SPACES.lastIndex = position;
  return position + (SPACES.exec(formula)?.[0].length ?? 0);
}

function toToken(groups: Record<string, string | undefined>, position: number, end: number): Token {
  const { number, text, error, word, symbol = '' } = groups;
  const place = { position, end };
  if (number !== undefined) return { type: 'number', value: toNumber(number, position), ...place };
  if (text !== undefined) {
    return { type: 'text', value: text.slice(1, -1).replaceAll('""', '"'), ...place };
  }
  if (error !== undefined) return { type: 'error', value: toCellError(error, position), ...place };
  if (word !== undefined) return { type: 'word', value: word, ...place };
  return { type: 'symbol', value: symbol, ...place };
}

function toNumber(source: string, position: number): number {
  const value = Number(source);
  if (!Number.isFinite(value)) throw syntaxProblem(position);
  return value;
}

function toCellError(source: string, position: number): CellError {
  const error = CELL_ERRORS.find((known) => known === source.toUpperCase());
  if (!error) throw syntaxProblem(position);
  return error;
}
