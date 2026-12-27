import { Download } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@components/Button';
import { useToast } from '@components/Toast';
import { errorCodeOf } from '@entities/http';
import { useExportSheet } from '@entities/sheet/hooks/useSheets';
import { saveFile } from '@/features/csv/services/saveFile';
import { whenSaved } from '@/features/csv/services/whenSaved';
import { localeOf } from '@i18n/index';
import type { OpenSheet } from '@entities/sheet/store/openSheet';

interface ExportButtonProps {
  sheet: OpenSheet;
  sheetId: string;
  sheetName: string;
}

export function ExportButton({ sheet, sheetId, sheetName }: ExportButtonProps) {
  const { t, i18n } = useTranslation();
  const showToast = useToast();
  const exportSheet = useExportSheet();
  const [busy, setBusy] = useState(false);

  async function exportCsv() {
    setBusy(true);
    try {
      if (!(await whenSaved(sheet))) {
        showToast(t('csv.export.unsaved'));
        return;
      }
      const locale = localeOf(i18n.language);
      const file = await exportSheet.mutateAsync({ id: sheetId, locale });
      saveFile(file, `${sheetName}.csv`);
    } catch (error) {
      showToast(t(`errors.${errorCodeOf(error)}`));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button loading={busy} onClick={() => void exportCsv()}>
      <Download aria-hidden="true" className="size-5" />
      {busy ? t('csv.export.preparing') : t('csv.export.action')}
    </Button>
  );
}
