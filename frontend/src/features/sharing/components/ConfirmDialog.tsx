import { useTranslation } from 'react-i18next';
import { Button } from '@components/Button';
import { Dialog } from '@components/Dialog';

interface ConfirmDialogProps {
  title: string;
  warning: string;
  action: string;
  onConfirm: () => void;
  onClose: () => void;
}

export function ConfirmDialog({ title, warning, action, onConfirm, onClose }: ConfirmDialogProps) {
  const { t } = useTranslation();

  return (
    <Dialog title={title} onClose={onClose}>
      <p className="mb-4 wrap-anywhere">{warning}</p>
      <div className="flex justify-end gap-2">
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button
          variant="danger"
          onClick={() => {
            onConfirm();
            onClose();
          }}
        >
          {action}
        </Button>
      </div>
    </Dialog>
  );
}
