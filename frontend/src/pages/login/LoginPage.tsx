import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { LoginForm } from '../../features/auth/components/LoginForm';

export function LoginPage() {
  const { t } = useTranslation();

  return (
    <main>
      <title>{`${t('login.title')} – Gridly`}</title>
      <h1>{t('login.title')}</h1>
      <LoginForm />
      <p>
        {t('login.noAccount')} <Link to="/register">{t('login.register')}</Link>
      </p>
    </main>
  );
}
