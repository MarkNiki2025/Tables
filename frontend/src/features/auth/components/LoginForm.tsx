import { loginRequestSchema } from '@gridly/shared/contracts';
import { useTranslation } from 'react-i18next';
import { useLogin } from '@entities/user/hooks/useUser';
import { CredentialsForm, type CredentialsField } from './CredentialsForm';

const FIELDS: readonly CredentialsField[] = [
  { name: 'email', autoComplete: 'email' },
  { name: 'password', autoComplete: 'current-password' },
];

export function LoginForm({ email }: { email?: string }) {
  const { t } = useTranslation();

  return (
    <CredentialsForm
      fields={FIELDS}
      defaultValues={{ email }}
      parse={(values) => loginRequestSchema.safeParse(values)}
      mutation={useLogin()}
      submitLabel={t('login.submit')}
    />
  );
}
