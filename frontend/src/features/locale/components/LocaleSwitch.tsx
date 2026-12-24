import { localeSchema, type Locale } from '@gridly/shared/contracts';
import { useTranslation } from 'react-i18next';
import { errorCodeOf } from '@entities/http';
import { useSession, useUpdateProfile } from '@entities/user/hooks/useUser';
import { saveGuestLocale } from '@i18n/guestLocale';

const LOCALE_NAMES: Record<Locale, string> = { uk: 'Українська', en: 'English' };

export function LocaleSwitch() {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const updateProfile = useUpdateProfile();

  function choose(locale: Locale) {
    if (updateProfile.isPending) return;
    if (session.data) {
      updateProfile.mutate({ locale });
      return;
    }
    updateProfile.reset();
    saveGuestLocale(locale);
    void i18n.changeLanguage(locale);
  }

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      {updateProfile.isError && (
        <p role="alert" className="text-sm text-error">
          {t(`errors.${errorCodeOf(updateProfile.error)}`)}
        </p>
      )}
      <div role="group" aria-label={t('common.language')} className="flex divide-x divide-line">
        {localeSchema.options.map((locale) => (
          <button
            key={locale}
            type="button"
            aria-label={LOCALE_NAMES[locale]}
            lang={locale}
            aria-pressed={i18n.language === locale}
            onClick={() => choose(locale)}
            className="min-h-9 px-3 text-sm text-quiet uppercase hover:text-ink aria-pressed:font-semibold aria-pressed:text-ink"
          >
            {locale}
          </button>
        ))}
      </div>
    </div>
  );
}
