import { secretTokenSchema } from '@gridly/shared/contracts';
import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router';
import { Button } from '@components/Button';
import { FormulaBar } from '@features/sheet/components/FormulaBar';
import { SheetGrid } from '@features/sheet/components/SheetGrid';
import { useGrid } from '@features/sheet/hooks/useGrid';
import { useSharedSheet } from './hooks/useSharedSheet';

export function SharedPage() {
  const token = useLocation().hash.slice(1);
  if (!secretTokenSchema.safeParse(token).success) return <InvalidLink />;
  return <SharedSheet key={token} token={token} />;
}

function InvalidLink() {
  const { t } = useTranslation();

  return (
    <main>
      <title>Gridly</title>
      <p role="alert">{t('errors.LINK_INVALID')}</p>
    </main>
  );
}

function SharedSheet({ token }: { token: string }) {
  const { t } = useTranslation();
  const sheet = useSharedSheet(token);
  const view = useSyncExternalStore(sheet.subscribe, sheet.getView);
  const grid = useGrid(sheet, false, () => {});
  const { header } = view;

  if (view.deleted || view.loadError === 'LINK_INVALID') return <InvalidLink />;

  if (view.loadError) {
    return (
      <main>
        <title>Gridly</title>
        <p role="alert">{t(`errors.${view.loadError}`)}</p>
        <Button onClick={() => void sheet.start()}>{t('common.retry')}</Button>
      </main>
    );
  }

  if (!header) {
    return (
      <main>
        <title>Gridly</title>
        <p role="status">{t('common.loading')}</p>
      </main>
    );
  }

  return (
    <main className="mb-4 flex max-w-none min-w-0 flex-col gap-2">
      <title>{`${header.name} – Gridly`}</title>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="wrap-anywhere">{header.name}</h1>
        <span className="rounded-full border border-control-line px-2.5 py-0.5 text-sm">
          {t('editor.viewOnly')}
        </span>
      </div>
      {view.liveDown && <p role="status">{t('editor.liveDown')}</p>}
      {view.calculationStopped && <p role="alert">{t('editor.calculationStopped')}</p>}
      <FormulaBar grid={grid} />
      <SheetGrid grid={grid} rowCount={header.rowCount} label={header.name} offline={false} />
    </main>
  );
}
