import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { Button } from '@components/Button';
import { useToast } from '@components/Toast';
import { PeopleInSheet } from './components/PeopleInSheet';
import { SheetGrid } from './components/SheetGrid';
import { useDelayedFlag } from './hooks/useDelayedFlag';
import { useOpenSheet } from './hooks/useOpenSheet';

const SAVING_NOTICE_DELAY_MS = 1000;
const LIVE_DOWN_NOTICE_DELAY_MS = 3000;

export function EditorPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const showToast = useToast();
  const sheet = useOpenSheet(id, (conflict) =>
    showToast(t('editor.conflict', { author: conflict.changedBy }), {
      label: t('editor.restore'),
      onSelect: () => sheet.restore(conflict),
    }),
  );
  const view = useSyncExternalStore(sheet.subscribe, sheet.getView);
  const { header } = view;
  const slowSave = useDelayedFlag(view.pending > 0, SAVING_NOTICE_DELAY_MS);
  const liveDown = useDelayedFlag(view.liveDown, LIVE_DOWN_NOTICE_DELAY_MS);

  if (view.loadError) {
    return (
      <main className="flex flex-wrap items-center gap-3">
        <p role="alert">{t(`errors.${view.loadError}`)}</p>
        <Button onClick={() => void sheet.start()}>{t('common.retry')}</Button>
        <Link to="/">{t('editor.back')}</Link>
      </main>
    );
  }

  if (view.deleted) {
    return (
      <main className="flex flex-wrap items-center gap-3">
        <p role="alert">{t('editor.sheetDeleted')}</p>
        <Link to="/">{t('editor.back')}</Link>
      </main>
    );
  }

  if (!header) {
    return (
      <main>
        <p role="status">{t('common.loading')}</p>
      </main>
    );
  }

  const saving = view.offline ? t('editor.offline') : slowSave ? t('editor.saving') : '';

  return (
    <main className="flex max-w-none min-w-0 flex-col gap-3">
      <title>{`${header.name} – Gridly`}</title>
      <Link to="/" className="self-start">
        {t('editor.back')}
      </Link>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="wrap-anywhere">{header.name}</h1>
        <span className="rounded-full border border-control-line px-2.5 py-0.5 text-sm">
          {t(`roles.${header.role}`)}
        </span>
      </div>
      <p role="status" className="min-h-6 text-sm text-quiet">
        {saving}
      </p>
      <PeopleInSheet presence={sheet.presence} />
      {liveDown && <p role="status">{t('editor.liveDown')}</p>}
      {view.error && <p role="alert">{t(`errors.${view.error}`)}</p>}
      {view.calculationStopped && <p role="alert">{t('editor.calculationStopped')}</p>}
      <SheetGrid
        sheet={sheet}
        rowCount={header.rowCount}
        editable={header.role !== 'VIEWER'}
        label={header.name}
      />
    </main>
  );
}
