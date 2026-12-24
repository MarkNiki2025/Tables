import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Card } from '@components/Card';
import { LoginForm } from '@features/auth/components/LoginForm';

export function LoginPage() {
  const { t } = useTranslation();

  return (
    <main className="max-w-108">
      <title>{`${t('login.title')} – Gridly`}</title>
      <Card>
        <h1 className="mb-4">{t('login.title')}</h1>
        <LoginForm />
        <p className="mt-4 text-center text-sm text-quiet">
          {t('login.noAccount')}{' '}
          <Link to="/register" className="inline-block">
            {t('login.register')}
          </Link>
        </p>
      </Card>
    </main>
  );
}
