import { useTranslation } from 'react-i18next';
import { Button } from '@components/Button';

export function RouteError() {
  const { t } = useTranslation();

  return (
    <main>
      <title>Gridly</title>
      <p role="alert">{t('common.pageFailed')}</p>
      <Button onClick={() => window.location.reload()}>{t('common.retry')}</Button>
    </main>
  );
}
