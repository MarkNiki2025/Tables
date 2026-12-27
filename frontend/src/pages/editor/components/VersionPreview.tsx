import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@components/Button';
import { useVersion } from '@entities/sheet/hooks/useVersions';
import type { VersionEntry } from '@gridly/shared/contracts';
import { axisOf } from '@gridly/shared/document';
import { keyOf } from '@entities/sheet/cell/address';
import { useGrid } from '@features/sheet/hooks/useGrid';
import { useVersionSheet } from '@pages/editor/hooks/useVersionSheet';
import { FormulaBar } from '@features/sheet/components/FormulaBar';
import { SheetGrid } from '@features/sheet/components/SheetGrid';

interface VersionPreviewProps {
  sheetId: string;
  entry: VersionEntry;
  canRestore: boolean;
  restoreDisabled: boolean;
  onRestore: () => void;
  onClose: () => void;
}

export function VersionPreview({
  sheetId,
  entry,
  canRestore,
  restoreDisabled,
  onRestore,
  onClose,
}: VersionPreviewProps) {
  const { t } = useTranslation();
  const sheet = useVersionSheet(sheetId, entry.version);
  const view = useSyncExternalStore(sheet.subscribe, sheet.getView);
  const grid = useGrid(sheet, false, () => {});
  const changedCells = useVersion(sheetId, entry.version).data?.changedCells;
  const { summary } = entry;

  const isHighlighted = useMemo(() => {
    const changed = new Set(changedCells?.map(({ row, column }) => keyOf(row, column)));
    const inserted =
      summary.type === 'INSERT_ROWS' || summary.type === 'INSERT_COLUMNS' ? summary : null;
    return (row: number, column: number) => {
      if (changed.has(keyOf(row, column))) return true;
      if (!inserted) return false;
      const line = axisOf(inserted) === 'row' ? row : column;
      return line >= inserted.at && line < inserted.at + inserted.count;
    };
  }, [changedCells, summary]);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (document.querySelector('dialog[open]')) return;
      onClose();
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <p role="status" className="font-semibold">
          {t('history.viewing', { version: entry.version })}
        </p>
        <Button onClick={onClose}>{t('history.back')}</Button>
        {canRestore && (
          <Button variant="primary" disabled={restoreDisabled} onClick={onRestore}>
            {t('history.restore')}
          </Button>
        )}
      </div>
      {view.loadError && <p role="alert">{t(`errors.${view.loadError}`)}</p>}
      {view.calculationStopped && <p role="alert">{t('editor.calculationStopped')}</p>}
      {view.header ? (
        <>
          <FormulaBar grid={grid} />
          <SheetGrid
            grid={grid}
            rowCount={view.header.rowCount}
            label={t('history.entry', { version: entry.version })}
            offline={false}
            isHighlighted={isHighlighted}
          />
        </>
      ) : (
        !view.loadError && <p role="status">{t('common.loading')}</p>
      )}
    </>
  );
}
