import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { Button } from '@components/Button';
import { useDismissToast, useToast } from '@components/Toast';
import { CHANGED_CELLS_MAX } from '@gridly/shared/document';
import { cellAddress } from '@/sheet/address';
import type { Conflict } from '@/sheet/openSheet';
import { FormulaBar } from './components/FormulaBar';
import { PeopleInSheet } from './components/PeopleInSheet';
import { SheetGrid } from './components/SheetGrid';
import { useDelayedFlag } from './hooks/useDelayedFlag';
import { useGrid, type GridRefusal } from './hooks/useGrid';
import { useOpenSheet } from './hooks/useOpenSheet';

const SAVING_NOTICE_DELAY_MS = 1000;
const SHOWN_ADDRESSES = 3;
const CONFLICTS_NOTICE = 'conflicts';

type RefusedCell = Conflict['cells'][number] & { changedBy: string[] };
const LIVE_DOWN_NOTICE_DELAY_MS = 3000;

export function EditorPage() {
  const { id = '' } = useParams();
  const { t, i18n } = useTranslation();
  const showToast = useToast();
  const dismissToast = useDismissToast();
  const refusedCells = useRef(new Map<string, RefusedCell>());
  const backToGrid = { onDismiss: () => grid.focusActive() };

  function showRefusal(refusal: GridRefusal) {
    showToast(
      t(`editor.refused.${refusal.code}`, {
        max: new Intl.NumberFormat(i18n.language).format(CHANGED_CELLS_MAX),
        address: refusal.address,
      }),
      undefined,
      backToGrid,
    );
  }

  function showMoveConflict({ cells, changedBy, operationId }: Conflict) {
    grid.keepRefusedMove(operationId);
    showToast(
      t('editor.moveConflict', { author: changedBy.join(', '), count: cells.length }),
      {
        label: t('editor.moveAgain'),
        onSelect: () => {
          grid.focusActive();
          grid.moveAgain(operationId);
        },
      },
      backToGrid,
    );
  }

  function showJoinedConflicts(conflict: Conflict) {
    const refused = refusedCells.current;
    for (const cell of conflict.cells) {
      const key = `${cell.row}:${cell.column}`;
      refused.delete(key);
      refused.set(key, { ...cell, changedBy: conflict.changedBy });
    }
    showRefusedCells(conflict);
  }

  function showRefusedCells(conflict: Conflict) {
    const refused = refusedCells.current;
    const cells = [...refused.values()];
    const author = [...new Set(cells.flatMap(({ changedBy }) => changedBy))].join(', ');
    const addresses = cells.map(({ row, column }) => cellAddress(row, column));
    const message =
      cells.length === 1
        ? t('editor.conflict', { author, address: addresses[0] })
        : t('editor.conflictMany', {
            author,
            count: cells.length,
            cells:
              addresses.slice(0, SHOWN_ADDRESSES).join(', ') +
              (addresses.length > SHOWN_ADDRESSES ? '…' : ''),
          });
    const restored: Conflict = {
      ...conflict,
      cells: cells.map(({ row, column, yourContent, refusedAt }) => ({
        row,
        column,
        yourContent,
        refusedAt,
      })),
    };
    showToast(
      message,
      {
        label: cells.length === 1 ? t('editor.restore') : t('editor.restoreMany'),
        onSelect: () => {
          grid.focusActive();
          const refusal = sheet.restore(restored);
          if (refusal) showRefusal({ code: refusal });
        },
      },
      { key: CONFLICTS_NOTICE, onClose: () => refused.clear(), ...backToGrid },
    );
  }

  function forgetChangedRefusedCells() {
    const refused = refusedCells.current;
    let changed: Conflict | null = null;
    for (const [key, cell] of refused) {
      if (!sheet.editedSince(cell.row, cell.column, cell.refusedAt)) continue;
      refused.delete(key);
      changed = { cells: [cell], changedBy: cell.changedBy, moved: false, operationId: '' };
    }
    if (!changed) return;
    if (refused.size === 0) dismissToast(CONFLICTS_NOTICE);
    else showRefusedCells(changed);
  }

  const sheet = useOpenSheet(id, (conflict) => {
    if (conflict.moved) showMoveConflict(conflict);
    else showJoinedConflicts(conflict);
  });
  const view = useSyncExternalStore(sheet.subscribe, sheet.getView);
  const { header } = view;
  const grid = useGrid(sheet, header !== null && header.role !== 'VIEWER', showRefusal);
  useEffect(() => sheet.subscribe(forgetChangedRefusedCells));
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
    <main className="flex max-w-none min-w-0 flex-col gap-2 ">
      <title>{`${header.name} – Gridly`}</title>
      <Link to="/" className="self-start">
        <Button>
          {t('editor.back')}
        </Button>
      </Link>
      <div className="flex flex-wrap items-baseline justify-between gap-3 ">
        <h1 className="wrap-anywhere ">
          {header.name}
        </h1>
        <p role="status" className="text-sm text-quiet">
        {saving}
        </p>
        <span className="rounded-full border border-control-line px-2.5 py-0.5 text-sm">
          {t(`roles.${header.role}`)}
        </span>
      </div>
      <PeopleInSheet presence={sheet.presence} />
      {liveDown && <p role="status">{t('editor.liveDown')}</p>}
      {view.error && <p role="alert">{t(`errors.${view.error}`)}</p>}
      {view.calculationStopped && <p role="alert">{t('editor.calculationStopped')}</p>}
      <FormulaBar grid={grid} />
      <SheetGrid grid={grid} rowCount={header.rowCount} label={header.name} />
    </main>
  );
}
