import { useTranslation } from 'react-i18next';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const RELATIVE_DAYS = 7;

export function useEditedAt(updatedAt: string, now: number): string {
  const { i18n } = useTranslation();
  return formatEditedAt(updatedAt, now, i18n.language);
}

export function formatEditedAt(updatedAt: string, now: number, locale: string): string {
  const then = new Date(updatedAt);
  const elapsed = Math.max(0, now - then.getTime());
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: 'short' });

  if (elapsed < MINUTE) return relative.format(0, 'second');
  if (elapsed < HOUR) return relative.format(-Math.floor(elapsed / MINUTE), 'minute');
  if (elapsed < DAY) return relative.format(-Math.floor(elapsed / HOUR), 'hour');

  const days = Math.round((startOfDay(new Date(now)) - startOfDay(then)) / DAY);
  if (days < RELATIVE_DAYS) return relative.format(-days, 'day');
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(then);
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}
