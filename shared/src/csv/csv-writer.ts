import type { CsvDelimiter } from '../contracts/csv.js';
import type { Locale } from '../contracts/user.js';
import type { CellValue } from '../calc/values.js';
import { exportedText } from './cell-text.js';
import { DELIMITER_CHARACTERS } from './delimiters.js';

export const CSV_START = '\uFEFF';

const NEEDS_QUOTES: Record<CsvDelimiter, RegExp> = {
  semicolon: /[";\t\r\n]/,
  comma: /[",\t\r\n]/,
  tab: /["\t\r\n]/,
};

export function exportDelimiter(locale: Locale): CsvDelimiter {
  return locale === 'uk' ? 'semicolon' : 'comma';
}

export function csvLine(values: CellValue[], locale: Locale): string {
  const delimiter = exportDelimiter(locale);
  const cells = values.map((value) => quoted(exportedText(value, locale), delimiter));
  return `${cells.join(DELIMITER_CHARACTERS[delimiter])}\r\n`;
}

function quoted(text: string, delimiter: CsvDelimiter): string {
  return NEEDS_QUOTES[delimiter].test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}
