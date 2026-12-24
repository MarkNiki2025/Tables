import { useTranslation } from 'react-i18next';
import { useHealth } from '../../entities/health/hooks/useHealth';

export function StatusPage() {
  const { t } = useTranslation();

  return (
    <main>
      <title>{`${t('status.title')} – Gridly`}</title>
      <h1>{t('status.title')}</h1>
      <div role="status">
        <HealthStatus />
      </div>
    </main>
  );
}

function HealthStatus() {
  const { t } = useTranslation();
  const health = useHealth();

  if (health.isPending) return <p>{t('status.checking')}</p>;
  if (health.isError) return <p>{t('status.serverDown')}</p>;

  return (
    <>
      <p>{t('status.serverUp')}</p>
      <p>{t(health.data.database === 'up' ? 'status.databaseUp' : 'status.databaseDown')}</p>
    </>
  );
}
