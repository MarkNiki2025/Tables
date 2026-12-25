import { COLUMN_COUNT, MAX_ROW_COUNT } from '../document/limits.js';

export interface CellAddress {
  row: number;
  column: number;
}

const REFERENCE = /^\$?([A-Z]+)\$?([1-9]\d*)$/i;
const LETTERS_IN_ALPHABET = 26;

export function isReference(word: string): boolean {
  return REFERENCE.test(word);
}

export function parseReference(word: string): CellAddress | null {
  const [, letters = '', digits = ''] = REFERENCE.exec(word) ?? [];
  const row = Number(digits) - 1;
  const column = columnIndex(letters);
  const isInside = row >= 0 && row < MAX_ROW_COUNT && column >= 0 && column < COLUMN_COUNT;
  return isInside ? { row, column } : null;
}

function columnIndex(letters: string): number {
  let count = 0;
  for (const letter of letters.toUpperCase()) {
    count = count * LETTERS_IN_ALPHABET + letter.charCodeAt(0) - 'A'.charCodeAt(0) + 1;
  }
  return count - 1;
}
