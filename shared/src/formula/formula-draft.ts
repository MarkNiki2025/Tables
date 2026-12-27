import type { Locale } from '../contracts/user.js';
import { findReferences, isSymbol } from './find-references.js';
import { toCanonicalContent } from './locales.js';
import { rangeBetween, type CellRange } from './references.js';
import { readUnfinishedTokens, type Token } from './tokens.js';

export interface DraftReference {
  start: number;
  end: number;
  range: CellRange;
}

export interface DraftCall {
  name: string;
  argumentIndex: number;
}

export interface DraftName {
  start: number;
  text: string;
}

export interface FormulaDraft {
  references: DraftReference[];
  canInsertReference: boolean;
  call: DraftCall | null;
  typedName: DraftName | null;
}

const FORMULA_START = '='.length;
const SYMBOLS_BEFORE_OPERAND = new Set([
  ...['(', ',', '+', '-', '*', '/', '^', '&'],
  ...['=', '<>', '<', '>', '<=', '>='],
]);

export function readFormulaDraft(typed: string, caret: number, locale: Locale): FormulaDraft {
  if (!typed.startsWith('=') || caret < FORMULA_START) {
    return { references: [], canInsertReference: false, call: null, typedName: null };
  }
  const tokens = readUnfinishedTokens(toCanonicalContent(typed, locale), FORMULA_START);
  return {
    references: draftReferences(tokens),
    canInsertReference: canInsertReference(tokens, caret),
    call: callAround(tokens, caret),
    typedName: nameEndingAt(tokens, caret),
  };
}

function draftReferences(tokens: Token[]): DraftReference[] {
  return findReferences(tokens).flatMap(({ start, end, corners }) => {
    const [first, last = first] = corners;
    return first && last ? [{ start, end, range: rangeBetween(first, last) }] : [];
  });
}

function canInsertReference(tokens: Token[], caret: number): boolean {
  const nextIndex = tokens.findIndex(({ type, position }) => type === 'end' || position >= caret);
  const previous = tokens[nextIndex - 1];
  if (startsOperand(tokens[nextIndex])) return false;
  if (!previous) return true;
  return (
    previous.end <= caret &&
    previous.type === 'symbol' &&
    SYMBOLS_BEFORE_OPERAND.has(previous.value)
  );
}

function startsOperand(token: Token | undefined): boolean {
  return token?.type === 'symbol' ? token.value === '(' : token?.type !== 'end';
}

function callAround(tokens: Token[], caret: number): DraftCall | null {
  const open: (DraftCall | null)[] = [];
  let previous: Token | undefined;
  for (const token of tokens) {
    if (token.type === 'end' || token.end > caret) break;
    const innermost = open.at(-1);
    if (isSymbol(token, '(')) open.push(callNamedBy(previous));
    if (isSymbol(token, ')')) open.pop();
    if (isSymbol(token, ',') && innermost) innermost.argumentIndex += 1;
    previous = token;
  }
  return open.findLast((call) => call !== null) ?? null;
}

function callNamedBy(token: Token | undefined): DraftCall | null {
  return token?.type === 'word' ? { name: token.value.toUpperCase(), argumentIndex: 0 } : null;
}

function nameEndingAt(tokens: Token[], caret: number): DraftName | null {
  const index = tokens.findIndex(({ type, end }) => type === 'word' && end === caret);
  const word = tokens[index];
  if (word?.type !== 'word' || isSymbol(tokens[index + 1], '(')) return null;
  return { start: word.position, text: word.value };
}
