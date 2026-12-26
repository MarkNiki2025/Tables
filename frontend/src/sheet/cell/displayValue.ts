import { isError, toText, type CellValue } from '@gridly/shared/calc';
import type { CellFormat, Locale } from '@gridly/shared/contracts';
import { typedText } from '@gridly/shared/document';
import { toLocalContent } from '@gridly/shared/formula';

export const VALUE_PENDING = '…';

type NumberFormat = NonNullable<CellFormat['number']>;

const NUMBER_OPTIONS: Record<NumberFormat, Intl.NumberFormatOptions> = {
  NUMBER: { maximumFractionDigits: 2 },
  CURRENCY: {
    style: 'currency',
    currency: 'UAH',
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  },
  PERCENT: { style: 'percent', maximumFractionDigits: 2 },
};

const formatters = new Map<string, Intl.NumberFormat>();

function formatterOf(locale: Locale, format: NumberFormat): Intl.NumberFormat {
  const key = `${locale} ${format}`;
  const known = formatters.get(key);
  if (known) return known;
  const formatter = new Intl.NumberFormat(locale, NUMBER_OPTIONS[format]);
  formatters.set(key, formatter);
  return formatter;
}

export function displayValue(value: CellValue, locale: Locale, format?: NumberFormat): string {
  const text = toText(value);
  if (isError(text)) return text.error;
  if (typeof value !== 'number') return text;
  return format ? formatterOf(locale, format).format(value) : toLocalContent(text, locale);
}

export function displayCell(
  content: string,
  value: CellValue | undefined,
  locale: Locale,
  format?: NumberFormat,
): string {
  if (content === '') return '';
  if (value !== undefined) return displayValue(value, locale, format);
  return content.startsWith('=')
    ? VALUE_PENDING
    : (typedText(content) ?? toLocalContent(content, locale));
}
