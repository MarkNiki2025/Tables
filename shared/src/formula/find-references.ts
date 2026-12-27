import { isReference, parseCellReference, type CellReference } from './references.js';
import type { Token } from './tokens.js';

export interface FoundReference {
  start: number;
  end: number;
  corners: CellReference[];
}

type WordToken = Token & { type: 'word' };

export function findReferences(tokens: Token[]): FoundReference[] {
  const found: FoundReference[] = [];

  for (let index = 0; index < tokens.length; index++) {
    const words = referenceWordsAt(tokens, index);
    const [first, last = first] = words;
    if (!first || !last) continue;
    if (last !== first) index += 2;

    const corners = words.map(({ value }) => parseCellReference(value));
    if (!corners.every((corner) => corner !== null)) continue;
    found.push({ start: first.position, end: last.end, corners });
  }
  return found;
}

function referenceWordsAt(tokens: Token[], index: number): WordToken[] {
  const [first, next, last] = tokens.slice(index, index + 3);
  if (!isReferenceToken(first) || isSymbol(next, '(')) return [];
  return isSymbol(next, ':') && isReferenceToken(last) ? [first, last] : [first];
}

function isReferenceToken(token: Token | undefined): token is WordToken {
  return token?.type === 'word' && isReference(token.value);
}

export function isSymbol(token: Token | undefined, symbol: string): boolean {
  return token?.type === 'symbol' && token.value === symbol;
}
