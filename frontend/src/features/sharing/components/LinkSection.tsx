import { DEFAULT_ACCESS_DAYS, type AccessDays, type ShareLink } from '@gridly/shared/contracts';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@components/Button';
import { useCreateLink, useRevokeLink } from '@entities/member/hooks/useSharing';
import { formatDate } from '@features/sharing/services/formats';
import { ConfirmDialog } from './ConfirmDialog';
import { DaysSelect } from './DaysSelect';
import { Failure } from './Failure';

export function LinkSection({ sheetId, link }: { sheetId: string; link: ShareLink | null }) {
  const { t, i18n } = useTranslation();
  const create = useCreateLink(sheetId);
  const revoke = useRevokeLink(sheetId);
  const [days, setDays] = useState<AccessDays>(DEFAULT_ACCESS_DAYS);
  const [isReplacing, setIsReplacing] = useState(false);
  const [copied, setCopied] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const address = create.data && `${window.location.origin}/s#${create.data.token}`;

  function createNew() {
    setCopied(false);
    create.mutate(days);
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      field.current?.select();
    }
  }

  return (
    <section className="grid gap-3">
      <h3 className="font-bold">{t('sharing.link')}</h3>
      {link && (
        <p className="text-sm text-quiet">
          {t('sharing.linkUntil', { date: formatDate(link.expiresAt, i18n.language) })}
        </p>
      )}
      {address && (
        <div className="grid gap-1">
          <div className="flex gap-2">
            <input
              ref={field}
              readOnly
              value={address}
              aria-label={t('sharing.linkAddress')}
              onFocus={(event) => event.target.select()}
              className="min-h-11 min-w-0 flex-1 rounded-lg border border-control-line bg-surface px-3"
            />
            <Button onClick={() => void copy(address)}>{t('sharing.copy')}</Button>
          </div>
          <p role="status" className="text-sm text-quiet">
            {t(copied ? 'sharing.copied' : 'sharing.shownOnce')}
          </p>
        </div>
      )}
      <DaysSelect value={days} onChange={setDays} />
      <div className="flex flex-wrap gap-2">
        <Button loading={create.isPending} onClick={link ? () => setIsReplacing(true) : createNew}>
          {t(link ? 'sharing.newLink' : 'sharing.createLink')}
        </Button>
        {link && (
          <Button
            loading={revoke.isPending}
            onClick={() => revoke.mutate(undefined, { onSuccess: () => create.reset() })}
          >
            {t('sharing.revoke')}
          </Button>
        )}
      </div>
      <Failure error={create.error ?? revoke.error} />
      {isReplacing && (
        <ConfirmDialog
          title={t('sharing.newLink')}
          warning={t('sharing.newLinkWarning')}
          action={t('sharing.newLink')}
          onConfirm={createNew}
          onClose={() => setIsReplacing(false)}
        />
      )}
    </section>
  );
}
