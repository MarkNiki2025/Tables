import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../../entities/user/hooks/useUser';
import { readGuestLocale } from '../../../i18n/guestLocale';

export function useLocaleSync(): void {
  const { i18n } = useTranslation();
  const profileLocale = useSession().data?.locale;

  useEffect(() => {
    void i18n.changeLanguage(profileLocale ?? readGuestLocale());
  }, [i18n, profileLocale]);
}
