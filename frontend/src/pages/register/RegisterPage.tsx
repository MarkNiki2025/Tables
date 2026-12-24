import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Card } from '@components/Card';
import { RegisterForm } from '@features/auth/components/RegisterForm';

export function RegisterPage() {
  const { t } = useTranslation();

  return (
    <main className="max-w-108">
      <title>{`${t('register.title')} – Gridly`}</title>
      <Card>
        <h1 className="mb-4">{t('register.title')}</h1>
        <RegisterForm />
        <p className="mt-4 text-center text-sm text-quiet">
          {t('register.hasAccount')}{' '}
          <Link to="/login" className="inline-block">
            {t('register.login')}
          </Link>
        </p>
      </Card>
    </main>
  );
}
