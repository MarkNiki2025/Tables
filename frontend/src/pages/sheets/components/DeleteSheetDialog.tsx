import { useTranslation } from 'react-i18next';
import { Button } from '@components/Button';
import { Dialog } from '@components/Dialog';
import { errorCodeOf } from '@entities/http';

interface DeleteSheetDialogProps {
  name: string;
  busy: boolean;
  error: Error | null;
  onConfirm: () => void;
  onClose: () => void;
}

export function DeleteSheetDialog({
  name,
  busy,
  error,
  onConfirm,
  onClose,
}: DeleteSheetDialogProps) {
  const { t } = useTranslation();

  return (
    <Dialog title={t('sheets.deleteTitle', { name })} busy={busy} onClose={onClose}>
      <p>{t('sheets.deleteWarning')}</p>
      {error && (
        <p role="alert" className="mt-4 text-sm text-error">
          {t(`errors.${errorCodeOf(error)}`)}
        </p>
      )}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button disabled={busy} onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button variant="danger" loading={busy} onClick={onConfirm}>
          {t('sheets.delete')}
        </Button>
      </div>
    </Dialog>
  );
}
