import { useTranslation } from 'react-i18next';
import { Button } from '@components/Button';
import { errorCodeOf } from '@entities/http';
import { useLogout } from '@entities/user/hooks/useUser';

export function SignOutButton() {
  const { t } = useTranslation();
  const logout = useLogout();

  return (
    <div>
      <Button loading={logout.isPending} onClick={() => logout.mutate()}>
        {t('common.signOut')}
      </Button>
      {logout.isError && (
        <p role="alert" className="mt-2 text-sm text-error">
          {t(`errors.${errorCodeOf(logout.error)}`)}
        </p>
      )}
    </div>
  );
}
