import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router';
import { Card } from '@components/Card';
import { RegisterForm } from '@features/auth/components/RegisterForm';
import { invitationIn } from '@features/sharing/services/invitationState';

export function RegisterPage() {
  const { t } = useTranslation();
  const state: unknown = useLocation().state;

  return (
    <main className="max-w-108">
      <title>{`${t('register.title')} – Gridly`}</title>
      <Card>
        <h1 className="mb-4">{t('register.title')}</h1>
        <RegisterForm email={invitationIn(state)?.email} />
        <p className="mt-4 text-center text-sm text-quiet">
          {t('register.hasAccount')}{' '}
          <Link to="/login" state={state} className="inline-block">
            {t('register.login')}
          </Link>
        </p>
      </Card>
    </main>
  );
}
