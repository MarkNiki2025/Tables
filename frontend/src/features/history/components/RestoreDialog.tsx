import { useTranslation } from 'react-i18next';
import { Button } from '@components/Button';
import { Dialog } from '@components/Dialog';

interface RestoreDialogProps {
  version: number;
  current: number;
  onConfirm: () => void;
  onClose: () => void;
}

export function RestoreDialog({ version, current, onConfirm, onClose }: RestoreDialogProps) {
  const { t } = useTranslation();

  return (
    <Dialog title={t('history.confirmTitle', { version })} onClose={onClose}>
      <p className="mb-4">{t('history.confirm', { current })}</p>
      <div className="flex justify-end gap-2">
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button variant="primary" onClick={onConfirm}>
          {t('history.confirmAction')}
        </Button>
      </div>
    </Dialog>
  );
}
