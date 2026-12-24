import { loginRequestSchema } from '@gridly/shared/contracts';
import { useTranslation } from 'react-i18next';
import { useLogin } from '../../../entities/user/useUser';
import { CredentialsForm, type CredentialsField } from '../../../features/auth/CredentialsForm';

const FIELDS: readonly CredentialsField[] = [
  { name: 'email', autoComplete: 'email' },
  { name: 'password', autoComplete: 'current-password' },
];

export function LoginForm() {
  const { t } = useTranslation();

  return (
    <CredentialsForm
      fields={FIELDS}
      parse={(values) => loginRequestSchema.safeParse(values)}
      mutation={useLogin()}
      submitLabel={t('login.submit')}
    />
  );
}
