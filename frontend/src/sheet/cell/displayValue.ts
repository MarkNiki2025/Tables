import { isError, toText, type CellValue } from '@gridly/shared/calc';
import type { Locale } from '@gridly/shared/contracts';
import { toLocalContent } from '@gridly/shared/formula';

export const VALUE_PENDING = '…';

export function displayValue(value: CellValue, locale: Locale): string {
  const text = toText(value);
  if (isError(text)) return text.error;
  return typeof value === 'number' ? toLocalContent(text, locale) : text;
}

export function displayCell(content: string, value: CellValue | undefined, locale: Locale): string {
  if (content === '') return '';
  if (value !== undefined) return displayValue(value, locale);
  return content.startsWith('=') ? VALUE_PENDING : toLocalContent(content, locale);
}
