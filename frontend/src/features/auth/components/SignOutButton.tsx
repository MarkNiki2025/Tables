import { useTranslation } from 'react-i18next';
import { errorCodeOf } from '../../../entities/http';
import { useLogout } from '../../../entities/user/hooks/useUser';

export function SignOutButton() {
  const { t } = useTranslation();
  const logout = useLogout();

  return (
    <div>
      <button
        type="button"
        aria-disabled={logout.isPending}
        onClick={() => {
          if (!logout.isPending) logout.mutate();
        }}
      >
        {t('common.signOut')}
      </button>
      {logout.isError && (
        <p role="alert" className="error-text">
          {t(`errors.${errorCodeOf(logout.error)}`)}
        </p>
      )}
    </div>
  );
}
