import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router';
import { Card } from '@components/Card';
import { LoginForm } from '@features/auth/components/LoginForm';
import { invitationIn } from '@features/sharing/services/invitationState';

export function LoginPage() {
  const { t } = useTranslation();
  const state: unknown = useLocation().state;

  return (
    <main className="max-w-108">
      <title>{`${t('login.title')} – Gridly`}</title>
      <Card>
        <h1 className="mb-4">{t('login.title')}</h1>
        <LoginForm email={invitationIn(state)?.email} />
        <p className="mt-4 text-center text-sm text-quiet">
          {t('login.noAccount')}{' '}
          <Link to="/register" state={state} className="inline-block">
            {t('login.register')}
          </Link>
        </p>
      </Card>
    </main>
  );
}
