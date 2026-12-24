import { useTranslation } from 'react-i18next';

export function RouteError() {
  const { t } = useTranslation();

  return (
    <main>
      <title>Gridly</title>
      <p role="alert">{t('common.pageFailed')}</p>
      <button type="button" onClick={() => window.location.reload()}>
        {t('common.retry')}
      </button>
    </main>
  );
}
