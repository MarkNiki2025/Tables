import { registerRequestSchema } from '@gridly/shared/contracts';
import { useTranslation } from 'react-i18next';
import { useRegister } from '../../../entities/user/useUser';
import { CredentialsForm, type CredentialsField } from '../../../features/auth/CredentialsForm';

const FIELDS: readonly CredentialsField[] = [
  { name: 'name', autoComplete: 'name' },
  { name: 'email', autoComplete: 'email' },
  { name: 'password', autoComplete: 'new-password', hint: 'TOO_SHORT' },
];

export function RegisterForm() {
  const { t, i18n } = useTranslation();

  return (
    <CredentialsForm
      fields={FIELDS}
      parse={(values) => registerRequestSchema.safeParse({ ...values, locale: i18n.language })}
      mutation={useRegister()}
      submitLabel={t('register.submit')}
    />
  );
}
