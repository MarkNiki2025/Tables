import { useTranslation } from 'react-i18next';
import { Navigate, Outlet } from 'react-router';
import { errorCodeOf } from '../../../entities/http';
import { useSession } from '../../../entities/user/hooks/useUser';

export function SessionGate({ allow }: { allow: 'guest' | 'user' }) {
  const { t } = useTranslation();
  const session = useSession();

  if (session.isPending) {
    return (
      <main>
        <title>Gridly</title>
        <p role="status">{t('common.loading')}</p>
      </main>
    );
  }

  if (session.isError) {
    return (
      <main>
        <title>Gridly</title>
        <p role="alert">{t(`errors.${errorCodeOf(session.error)}`)}</p>
        <button type="button" onClick={() => void session.refetch()}>
          {t('common.retry')}
        </button>
      </main>
    );
  }

  const visitor = session.data ? 'user' : 'guest';
  if (visitor !== allow) return <Navigate to={visitor === 'user' ? '/' : '/login'} replace />;
  return <Outlet />;
}
