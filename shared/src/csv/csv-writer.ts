import type { CsvDelimiter } from '../contracts/csv.js';
import type { Locale } from '../contracts/user.js';
import type { CellValue } from '../calc/values.js';
import { exportedText } from './cell-text.js';
import { DELIMITER_CHARACTERS } from './delimiters.js';

export const CSV_START = '\uFEFF';

const NEEDS_QUOTES = /[",;\t\r\n]/;

export function exportDelimiter(locale: Locale): CsvDelimiter {
  return locale === 'uk' ? 'semicolon' : 'comma';
}

export function csvLine(values: CellValue[], locale: Locale): string {
  const separator = DELIMITER_CHARACTERS[exportDelimiter(locale)];
  return `${values.map((value) => quoted(exportedText(value, locale))).join(separator)}\r\n`;
}

function quoted(text: string): string {
  return NEEDS_QUOTES.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}
