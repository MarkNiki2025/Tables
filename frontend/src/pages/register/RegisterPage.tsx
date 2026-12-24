import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { RegisterForm } from '../../features/auth/components/RegisterForm';

export function RegisterPage() {
  const { t } = useTranslation();

  return (
    <main>
      <title>{`${t('register.title')} – Gridly`}</title>
      <h1>{t('register.title')}</h1>
      <RegisterForm />
      <p>
        {t('register.hasAccount')} <Link to="/login">{t('register.login')}</Link>
      </p>
    </main>
  );
}
