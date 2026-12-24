import { localeSchema, type Locale } from '@gridly/shared/contracts';
import { useTranslation } from 'react-i18next';
import { errorCodeOf } from '../../../entities/http';
import { useSession, useUpdateProfile } from '../../../entities/user/hooks/useUser';
import { saveGuestLocale } from '../../../i18n/guestLocale';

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
    <div className="locale-switch">
      {updateProfile.isError && (
        <p role="alert" className="error-text">
          {t(`errors.${errorCodeOf(updateProfile.error)}`)}
        </p>
      )}
      <div role="group" aria-label={t('common.language')} className="locale-options">
        {localeSchema.options.map((locale) => (
          <button
            key={locale}
            type="button"
            lang={locale}
            aria-pressed={i18n.language === locale}
            onClick={() => choose(locale)}
          >
            {LOCALE_NAMES[locale]}
          </button>
        ))}
      </div>
    </div>
  );
}
