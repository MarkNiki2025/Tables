import { DEFAULT_ACCESS_DAYS, type Member, type Sharing } from '@gridly/shared/contracts';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@components/Button';
import { Menu } from '@components/Menu';
import {
  useCancelInvitation,
  useChangeRole,
  useInvite,
  useRemoveMember,
} from '@entities/member/hooks/useSharing';
import { formatDate } from '@features/sharing/services/formats';
import { ConfirmDialog } from './ConfirmDialog';
import { Failure } from './Failure';

export function PeopleList({ sheetId, sharing }: { sheetId: string; sharing: Sharing }) {
  const { t, i18n } = useTranslation();
  const changeRole = useChangeRole(sheetId);
  const remove = useRemoveMember(sheetId);
  const cancel = useCancelInvitation(sheetId);
  const resend = useInvite(sheetId);
  const [removing, setRemoving] = useState<Member | null>(null);

  return (
    <div className="grid gap-4">
      <ul aria-label={t('sharing.members')} className="grid gap-2">
        {sharing.members.map((member) => (
          <li key={member.userId} className="flex items-center justify-between gap-2">
            <div className="min-w-0 wrap-anywhere">
              <p>{member.name}</p>
              <p className="text-sm text-quiet">{member.email}</p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <span className="text-sm text-quiet">{t(`roles.${member.role}`)}</span>
              {member.role === 'OWNER' ? (
                <span className="size-9" />
              ) : (
                <Menu
                  label={t('sharing.actions', { name: member.name })}
                  items={[
                    ...(['EDITOR', 'VIEWER'] as const).map((role) => ({
                      label: t('sharing.makeRole', { role: t(`roles.${role}`) }),
                      disabled: member.role === role,
                      onSelect: () => changeRole.mutate({ userId: member.userId, role }),
                    })),
                    {
                      label: t('sharing.remove'),
                      danger: true,
                      onSelect: () => setRemoving(member),
                    },
                  ]}
                />
              )}
            </div>
          </li>
        ))}
      </ul>
      {sharing.invitations.length > 0 && (
        <section className="grid gap-2">
          <h3 className="font-bold">{t('sharing.pending')}</h3>
          <ul className="grid gap-3">
            {sharing.invitations.map((invitation) => (
              <li key={invitation.id} className="grid gap-1">
                <p className="wrap-anywhere">{invitation.email}</p>
                <p className="text-sm text-quiet">
                  {t('sharing.invitedAs', {
                    role: t(`roles.${invitation.role}`),
                    date: formatDate(invitation.expiresAt, i18n.language),
                  })}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    loading={resend.isPending && resend.variables.email === invitation.email}
                    onClick={() =>
                      resend.mutate({
                        email: invitation.email,
                        role: invitation.role,
                        days: DEFAULT_ACCESS_DAYS,
                      })
                    }
                  >
                    {t('sharing.sendAgain')}
                  </Button>
                  <Button onClick={() => cancel.mutate(invitation.id)}>{t('common.cancel')}</Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {resend.data && (
        <p
          role={resend.data.emailSent ? 'status' : 'alert'}
          className={`text-sm wrap-anywhere ${resend.data.emailSent ? 'text-quiet' : 'text-error'}`}
        >
          {t(resend.data.emailSent ? 'sharing.sent' : 'sharing.notSent', {
            email: resend.data.invitation.email,
          })}
        </p>
      )}
      <Failure error={changeRole.error ?? remove.error ?? cancel.error ?? resend.error} />
      {removing && (
        <ConfirmDialog
          title={t('sharing.removeTitle', { name: removing.name })}
          warning={t('sharing.removeWarning')}
          action={t('sharing.remove')}
          onConfirm={() => remove.mutate(removing.userId)}
          onClose={() => setRemoving(null)}
        />
      )}
    </div>
  );
}
