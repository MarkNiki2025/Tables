import { useTranslation } from 'react-i18next';
import { Button } from '@components/Button';
import { Dialog } from '@components/Dialog';
import { useSharing } from '@entities/member/hooks/useSharing';
import { Failure } from './Failure';
import { InviteForm } from './InviteForm';
import { LinkSection } from './LinkSection';
import { PeopleList } from './PeopleList';

interface ShareDialogProps {
  sheetId: string;
  sheetName: string;
  onClose: () => void;
}

export function ShareDialog({ sheetId, sheetName, onClose }: ShareDialogProps) {
  const { t } = useTranslation();
  const sharing = useSharing(sheetId);

  return (
    <Dialog title={t('sharing.title', { name: sheetName })} onClose={onClose}>
      <div className="grid gap-5">
        <InviteForm sheetId={sheetId} />
        {sharing.data ? (
          <>
            <PeopleList sheetId={sheetId} sharing={sharing.data} />
            <LinkSection sheetId={sheetId} link={sharing.data.link} />
          </>
        ) : (
          <>
            {sharing.isPending && <p role="status">{t('common.loading')}</p>}
            <Failure error={sharing.error} />
          </>
        )}
        <div className="flex justify-end">
          <Button onClick={onClose}>{t('sharing.close')}</Button>
        </div>
      </div>
    </Dialog>
  );
}
