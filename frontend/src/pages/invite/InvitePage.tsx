import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router';
import { Button } from '@components/Button';
import { Card } from '@components/Card';
import { errorCodeOf } from '@entities/http';
import { useAcceptInvitation, useInvitation } from '@entities/member/hooks/useSharing';
import { useSession } from '@entities/user/hooks/useUser';
import { SignOutButton } from '@features/auth/components/SignOutButton';
import { invitationIn, type InvitationState } from '@features/sharing/services/invitationState';

export function InvitePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const state: unknown = location.state;
  const { hash } = location;
  const token = hash.slice(1) || (invitationIn(state)?.token ?? '');
  const invitation = useInvitation(token);
  const session = useSession();
  const accept = useAcceptInvitation();

  useEffect(() => {
    if (hash === '') return;
    const kept: InvitationState = { invitation: { token: hash.slice(1) } };
    void navigate('/invite', { replace: true, state: kept });
  }, [hash, navigate]);

  function content() {
    if (token === '') return <p role="alert">{t('errors.INVITATION_INVALID')}</p>;
    if (invitation.isError) {
      return <p role="alert">{t(`errors.${errorCodeOf(invitation.error)}`)}</p>;
    }
    if (!invitation.data || session.isPending) {
      return <p role="status">{t('common.loading')}</p>;
    }

    const { sheetName, email, role } = invitation.data;
    const user = session.data;
    const kept: InvitationState = { invitation: { token, email } };
    const offer = (
      <p className="wrap-anywhere">
        {t('invite.offer', { name: sheetName, role: t(`roles.${role}`) })}
      </p>
    );

    if (!user) {
      return (
        <>
          {offer}
          <p className="text-sm wrap-anywhere text-quiet">{t('invite.signInAs', { email })}</p>
          <Link to="/register" state={kept}>
            {t('login.register')}
          </Link>
          <Link to="/login" state={kept}>
            {t('register.login')}
          </Link>
        </>
      );
    }

    if (user.email.toLowerCase() !== email.toLowerCase()) {
      return (
        <>
          <p role="alert" className="wrap-anywhere">
            {t('invite.otherEmail', { email, current: user.email })}
          </p>
          <SignOutButton />
        </>
      );
    }

    return (
      <>
        {offer}
        <Button
          variant="primary"
          loading={accept.isPending}
          onClick={() =>
            accept.mutate(token, {
              onSuccess: ({ sheetId }) => void navigate(`/sheets/${sheetId}`, { replace: true }),
            })
          }
        >
          {t('invite.join')}
        </Button>
        {accept.isError && (
          <p role="alert" className="text-sm text-error">
            {t(`errors.${errorCodeOf(accept.error)}`)}
          </p>
        )}
      </>
    );
  }

  return (
    <main className="max-w-108">
      <title>{`${t('invite.title')} – Gridly`}</title>
      <Card>
        <div className="grid gap-4">
          <h1>{t('invite.title')}</h1>
          {content()}
          <Link to="/" className="justify-self-center text-sm">
            {t('editor.back')}
          </Link>
        </div>
      </Card>
    </main>
  );
}
