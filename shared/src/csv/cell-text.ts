import type { CsvDelimiter } from '../contracts/csv.js';
import type { Locale } from '../contracts/user.js';
import { isError, toText, type CellValue } from '../calc/values.js';
import { asTypedText } from '../document/typed-text.js';
import { toCanonicalContent, toLocalContent } from '../formula/locales.js';

const ESCAPED_TEXT = /^'+[=+\-@\t\r\n]/;
const DANGEROUS_IN_SPREADSHEETS = /^'*[=+\-@\t\r\n]/;
const READ_AS_FORMULA_OR_SIGN = /^[=+@]/;

export interface ImportedCell {
  content: string;
  becameText: boolean;
}

export function importedCell(text: string, delimiter: CsvDelimiter): ImportedCell {
  if (READ_AS_FORMULA_OR_SIGN.test(text)) return { content: asTypedText(text), becameText: true };
  if (ESCAPED_TEXT.test(text)) return { content: text, becameText: false };
  if (text.startsWith("'")) return { content: asTypedText(text), becameText: false };
  const locale: Locale = delimiter === 'comma' ? 'en' : 'uk';
  return { content: toCanonicalContent(text, locale), becameText: false };
}

export function exportedText(value: CellValue, locale: Locale): string {
  const text = toText(value);
  if (isError(text)) return text.error;
  if (typeof value === 'number') return toLocalContent(text, locale);
  return DANGEROUS_IN_SPREADSHEETS.test(text) ? `'${text}` : text;
}
