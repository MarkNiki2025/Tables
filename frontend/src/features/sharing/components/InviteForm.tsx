import {
  DEFAULT_ACCESS_DAYS,
  inviteRequestSchema,
  toFieldErrors,
  type AccessDays,
  type FieldErrorCode,
  type GivenRole,
} from '@gridly/shared/contracts';
import { useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@components/Button';
import { Input } from '@components/Input';
import { useInvite } from '@entities/member/hooks/useSharing';
import { DaysSelect } from './DaysSelect';
import { Failure } from './Failure';
import { Select } from '@components/Select';

export function InviteForm({ sheetId }: { sheetId: string }) {
  const { t } = useTranslation();
  const invite = useInvite(sheetId);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<GivenRole>('EDITOR');
  const [days, setDays] = useState<AccessDays>(DEFAULT_ACCESS_DAYS);
  const [emailError, setEmailError] = useState<FieldErrorCode>();

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (invite.isPending) return;
    const request = inviteRequestSchema.safeParse({ email, role, days });
    if (!request.success) {
      invite.reset();
      setEmailError(toFieldErrors(request.error)[0]?.code);
      return;
    }
    setEmailError(undefined);
    invite.mutate(request.data, { onSuccess: () => setEmail('') });
  }

  return (
    <form noValidate onSubmit={submit} className="grid gap-3">
      <Input
        label={t('fields.email')}
        type="email"
        autoComplete="off"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        error={emailError && t(`fieldErrors.${emailError}`)}
      />
      <div className="grid grid-cols-2 gap-3">
        <Select
          label={t('sharing.role')}
          value={role}
          options={[
            { value: 'EDITOR', label: t('roles.EDITOR') },
            { value: 'VIEWER', label: t('roles.VIEWER') },
          ]}
          onChange={(chosen) => setRole(chosen === 'VIEWER' ? 'VIEWER' : 'EDITOR')}
        />
        <DaysSelect value={days} onChange={setDays} />
      </div>
      <Button type="submit" variant="primary" loading={invite.isPending}>
        {t('sharing.invite')}
      </Button>
      <Failure error={invite.error} />
      {invite.data && (
        <p
          role={invite.data.emailSent ? 'status' : 'alert'}
          className={`text-sm wrap-anywhere ${invite.data.emailSent ? 'text-quiet' : 'text-error'}`}
        >
          {t(invite.data.emailSent ? 'sharing.sent' : 'sharing.notSent', {
            email: invite.data.invitation.email,
          })}
        </p>
      )}
    </form>
  );
}
