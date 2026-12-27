import { COLUMN_COUNT, MAX_ROW_COUNT } from '../document/limits.js';

export interface CellAddress {
  row: number;
  column: number;
}

export interface CellRange {
  from: CellAddress;
  to: CellAddress;
}

export interface CellReference extends CellAddress {
  hasFixedColumn: boolean;
  hasFixedRow: boolean;
}

const REFERENCE = /^(\$?)([A-Z]+)(\$?)([1-9]\d*)$/i;
const FIRST_LETTER_CODE = 'A'.charCodeAt(0);
const LETTERS_IN_ALPHABET = 26;

export function isReference(word: string): boolean {
  return REFERENCE.test(word);
}

export function parseReference(word: string): CellAddress | null {
  const reference = parseCellReference(word);
  return reference && { row: reference.row, column: reference.column };
}

export function parseCellReference(word: string): CellReference | null {
  const [, columnSign, letters = '', rowSign, digits = ''] = REFERENCE.exec(word) ?? [];
  const address = { row: Number(digits) - 1, column: columnIndex(letters) };
  if (!isInSheet(address)) return null;
  return { ...address, hasFixedColumn: columnSign === '$', hasFixedRow: rowSign === '$' };
}

export function writeReference(reference: CellReference): string {
  const columnSign = reference.hasFixedColumn ? '$' : '';
  const rowSign = reference.hasFixedRow ? '$' : '';
  return `${columnSign}${columnName(reference.column)}${rowSign}${reference.row + 1}`;
}

export function rangeBetween(start: CellAddress, end: CellAddress): CellRange {
  return {
    from: { row: Math.min(start.row, end.row), column: Math.min(start.column, end.column) },
    to: { row: Math.max(start.row, end.row), column: Math.max(start.column, end.column) },
  };
}

export function columnName(column: number): string {
  return String.fromCharCode(FIRST_LETTER_CODE + column);
}

export function isInSheet({ row, column }: CellAddress): boolean {
  return row >= 0 && row < MAX_ROW_COUNT && column >= 0 && column < COLUMN_COUNT;
}

function columnIndex(letters: string): number {
  let count = 0;
  for (const letter of letters.toUpperCase()) {
    count = count * LETTERS_IN_ALPHABET + letter.charCodeAt(0) - FIRST_LETTER_CODE + 1;
  }
  return count - 1;
}
