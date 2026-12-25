import type { StructureChange } from '../contracts/structure.js';
import { axisOf, linesAfter } from '../document/structure-change.js';
import {
  isInSheet,
  isReference,
  parseCellReference,
  writeReference,
  type CellAddress,
  type CellRange,
  type CellReference,
} from './references.js';
import { readTokens, type Token } from './tokens.js';

export interface CellOffset {
  rows: number;
  columns: number;
}

type WordToken = Token & { type: 'word' };

interface FoundReference {
  start: number;
  end: number;
  corners: CellReference[];
}

type MoveCorners = (corners: CellReference[]) => CellReference[] | null;

const FORMULA_START = '='.length;

export function shiftReferences(content: string, offset: CellOffset): string {
  return moveReferences(content, (corners) =>
    corners.map((corner) => ({
      ...corner,
      row: corner.hasFixedRow ? corner.row : corner.row + offset.rows,
      column: corner.hasFixedColumn ? corner.column : corner.column + offset.columns,
    })),
  );
}

export function followMovedCells(content: string, moved: CellRange, offset: CellOffset): string {
  return moveReferences(content, (corners) => {
    if (!corners.every((corner) => isInRange(corner, moved))) return corners;
    return corners.map((corner) => ({
      ...corner,
      row: corner.row + offset.rows,
      column: corner.column + offset.columns,
    }));
  });
}

export function followStructureChange(content: string, change: StructureChange): string {
  const axis = axisOf(change);
  return moveReferences(content, (corners) => {
    const lines = corners.map((corner) => corner[axis]);
    const first = Math.min(...lines);
    const after = linesAfter(change, { first, last: Math.max(...lines) });
    if (!after) return null;
    const moved = lines.map((line) => (line === first ? after.first : after.last));
    if (moved.every((line, index) => line === lines[index])) return corners;
    return corners.map((corner, index) => ({ ...corner, [axis]: moved[index] }));
  });
}

function moveReferences(content: string, move: MoveCorners): string {
  if (!content.startsWith('=')) return content;

  let result = '';
  let copiedUpTo = 0;
  for (const { start, end, corners } of findReferences(content)) {
    const moved = move(corners);
    if (moved === corners) continue;
    result += content.slice(copiedUpTo, start) + (moved ? writeCorners(moved) : '#REF!');
    copiedUpTo = end;
  }
  return result + content.slice(copiedUpTo);
}

function findReferences(formula: string): FoundReference[] {
  const tokens = readTokens(formula, FORMULA_START);
  const found: FoundReference[] = [];

  for (let index = 0; index < tokens.length; index++) {
    const words = referenceWordsAt(tokens, index);
    const [first, last = first] = words;
    if (!first || !last) continue;
    if (last !== first) index += 2;

    const corners = words.map(({ value }) => parseCellReference(value));
    if (!corners.every((corner) => corner !== null)) continue;
    found.push({ start: first.position, end: last.position + last.value.length, corners });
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

function isSymbol(token: Token | undefined, symbol: string): boolean {
  return token?.type === 'symbol' && token.value === symbol;
}

function isInRange({ row, column }: CellAddress, { from, to }: CellRange): boolean {
  return row >= from.row && row <= to.row && column >= from.column && column <= to.column;
}

function writeCorners(corners: CellReference[]): string {
  return corners.every(isInSheet) ? corners.map(writeReference).join(':') : '#REF!';
}
