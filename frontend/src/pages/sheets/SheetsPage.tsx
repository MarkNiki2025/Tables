import { useTranslation } from 'react-i18next';
import { SignOutButton } from '../../features/auth/components/SignOutButton';

export function SheetsPage() {
  const { t } = useTranslation();

  return (
    <main>
      <title>{`${t('sheets.title')} – Gridly`}</title>
      <h1>{t('sheets.title')}</h1>
      <p>{t('sheets.empty')}</p>
      <SignOutButton />
    </main>
  );
}
