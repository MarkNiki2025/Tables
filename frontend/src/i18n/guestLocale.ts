import { localeSchema, type Locale } from '@gridly/shared/contracts';

const STORAGE_KEY = 'gridly.locale';
export const DEFAULT_LOCALE: Locale = 'uk';

export function readGuestLocale(): Locale {
  const stored = localeSchema.safeParse(localStorage.getItem(STORAGE_KEY));
  return stored.success ? stored.data : DEFAULT_LOCALE;
}

export function saveGuestLocale(locale: Locale): void {
  localStorage.setItem(STORAGE_KEY, locale);
}
