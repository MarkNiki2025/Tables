import { useTranslation } from 'react-i18next';
import { Navigate, Outlet, useLocation } from 'react-router';
import { Button } from '@components/Button';
import { errorCodeOf } from '@entities/http';
import { useSession } from '@entities/user/hooks/useUser';
import { invitationIn } from '@features/sharing/services/invitationState';

export function SessionGate({ allow }: { allow: 'guest' | 'user' }) {
  const { t } = useTranslation();
  const session = useSession();
  const state: unknown = useLocation().state;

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
        <Button onClick={() => void session.refetch()}>{t('common.retry')}</Button>
      </main>
    );
  }

  const visitor = session.data ? 'user' : 'guest';
  if (visitor !== allow) {
    if (visitor === 'guest') return <Navigate to="/login" replace />;
    const invitation = invitationIn(state);
    return invitation ? (
      <Navigate to="/invite" state={{ invitation }} replace />
    ) : (
      <Navigate to="/" replace />
    );
  }
  return <Outlet />;
}
