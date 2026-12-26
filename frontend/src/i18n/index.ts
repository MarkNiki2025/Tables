import { localeSchema, type Locale } from '@gridly/shared/contracts';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { en } from './en';
import { DEFAULT_LOCALE, readGuestLocale } from './guestLocale';
import { uk } from './uk';

i18n.on('languageChanged', (language) => {
  document.documentElement.lang = language;
});

void i18n.use(initReactI18next).init({
  resources: { uk: { translation: uk }, en: { translation: en } },
  lng: readGuestLocale(),
  fallbackLng: DEFAULT_LOCALE,
  initAsync: false,
  interpolation: { escapeValue: false },
});

export { i18n };

export function localeOf(language: string): Locale {
  const parsed = localeSchema.safeParse(language);
  return parsed.success ? parsed.data : DEFAULT_LOCALE;
}
