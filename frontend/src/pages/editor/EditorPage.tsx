import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { History, Redo2, Undo2, Share2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { Button } from '@components/Button';
import { Tooltip } from '@components/Tooltip';
import { ShareDialog } from '@features/sharing/components/ShareDialog';
import { useDismissToast, useToast } from '@components/Toast';
import type { SavedStructureChange, VersionEntry } from '@gridly/shared/contracts';
import { ExportButton } from '@/features/csv/components/ExportButton';
import { localeOf } from '@i18n/index';
import { HistoryPanel } from '@features/history/components/HistoryPanel';
import { RestoreDialog } from '@features/history/components/RestoreDialog';
import { axisOf, CHANGED_CELLS_MAX, positionAfter } from '@gridly/shared/document';
import { toLocalContent } from '@gridly/shared/formula';
import { cellAddress } from '@/sheet/cell/address';
import type {
  Conflict,
  FormatsRefused,
  StructureRefused,
  UndoOutcome,
} from '@/sheet/store/openSheet';
import { FormatToolbar } from './components/FormatToolbar';
import { FormulaBar } from '@features/sheet/components/FormulaBar';
import { PeopleInSheet } from './components/PeopleInSheet';
import { SheetGrid } from '@features/sheet/components/SheetGrid';
import { VersionPreview } from './components/VersionPreview';
import { linesLabel } from '@features/sheet/components/StructureMenu';
import { useBrowserOnline } from './hooks/useBrowserOnline';
import { useDelayedFlag } from './hooks/useDelayedFlag';
import { useGrid, type GridRefusal } from '@features/sheet/hooks/useGrid';
import type { EditedCell } from '@/sheet/store/editQueue';
import { useOpenSheet } from './hooks/useOpenSheet';
import { useUndoKeys } from './hooks/useUndoKeys';
import { useSession } from '@entities/user/hooks/useUser';

const SAVING_NOTICE_DELAY_MS = 1000;
const SHOWN_ADDRESSES = 3;
const CONFLICTS_NOTICE = 'conflicts';

type RefusedCell = Conflict['cells'][number] & { changedBy: string[] };
const LIVE_DOWN_NOTICE_DELAY_MS = 3000;

function listed(addresses: string[]): string {
  const shown = addresses.slice(0, SHOWN_ADDRESSES).join(', ');
  return addresses.length > SHOWN_ADDRESSES ? `${shown}…` : shown;
}

export function EditorPage() {
  const { id = '' } = useParams();
  const { t, i18n } = useTranslation();
  const showToast = useToast();
  const dismissToast = useDismissToast();
  const session = useSession();
  const refusedCells = useRef(new Map<string, RefusedCell>());
  const backToGrid = { onDismiss: () => grid.focusActive() };

  function showRefusal(refusal: GridRefusal) {
    showToast(
      t(`editor.refused.${refusal.code}`, {
        max: new Intl.NumberFormat(i18n.language).format(CHANGED_CELLS_MAX),
        address: refusal.address,
        text: refusal.text,
      }),
      undefined,
      { ...backToGrid, keep: refusal.text !== undefined },
    );
  }

  function lostToRestoreMessage(cells: Conflict['cells']) {
    const [first] = cells;
    const addresses = cells.map(({ row, column }) => cellAddress(row, column));
    return first && cells.length === 1
      ? t('editor.conflictRestored', {
          address: addresses[0],
          text: toLocalContent(first.yourContent, localeOf(i18n.language)),
        })
      : t('editor.conflictManyRestored', { count: cells.length, cells: listed(addresses) });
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
    const restoredOver = conflict.cells.filter(({ restored }) => restored);
    if (restoredOver.length > 0) {
      showToast(lostToRestoreMessage(restoredOver), undefined, { ...backToGrid, keep: true });
    }
    const others = conflict.cells.filter(({ restored }) => !restored);
    if (others.length === 0) return;
    for (const cell of others) {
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
    const allDeleted = cells.every(({ deleted }) => deleted);
    const allRestored = cells.every(({ restored }) => restored);
    const shownAddresses = listed(addresses);
    const deletedMessage =
      cells.length === 1
        ? t('editor.conflictDeleted', { address: addresses[0] })
        : t('editor.conflictManyDeleted', { count: cells.length, cells: shownAddresses });
    const overwrittenMessage =
      cells.length === 1
        ? t('editor.conflict', { author, address: addresses[0] })
        : t('editor.conflictMany', { author, count: cells.length, cells: shownAddresses });
    const message = allRestored
      ? lostToRestoreMessage(cells)
      : allDeleted
        ? deletedMessage
        : overwrittenMessage;
    const restored: Conflict = {
      ...conflict,
      cells: cells.map(({ row, column, yourContent, refusedAt, deleted, restored }) => ({
        row,
        column,
        yourContent,
        refusedAt,
        deleted,
        ...(restored && { restored }),
      })),
    };
    const restoring = allDeleted
      ? undefined
      : {
          label: cells.length === 1 ? t('editor.restore') : t('editor.restoreMany'),
          onSelect: () => {
            grid.focusActive();
            const refusal = sheet.restore(restored);
            if (refusal) showRefusal({ code: refusal });
          },
        };
    showToast(message, restoring, {
      key: CONFLICTS_NOTICE,
      onClose: () => refused.clear(),
      ...backToGrid,
    });
  }

  function followRefusedCells(change: SavedStructureChange['change']) {
    const refused = refusedCells.current;
    if (refused.size === 0) return;
    const followed = new Map<string, RefusedCell>();
    for (const [key, cell] of refused) {
      if (change.type === 'RESTORE') {
        followed.set(key, { ...cell, deleted: true, restored: true });
        continue;
      }
      const moved = cell.deleted ? null : positionAfter(change, cell);
      if (moved) followed.set(`${moved.row}:${moved.column}`, { ...cell, ...moved });
      else followed.set(key, { ...cell, deleted: true });
    }
    refusedCells.current = followed;
    const [first] = followed.values();
    if (first)
      showRefusedCells({ cells: [], changedBy: first.changedBy, moved: false, operationId: '' });
  }

  function showForbiddenEdits(cells: EditedCell[]) {
    const addresses = cells.map(({ row, column }) => cellAddress(row, column));
    const text = cells.map(({ content }) => content).join(', ');
    showToast(t('editor.editsForbidden', { cells: listed(addresses), text }), undefined, {
      ...backToGrid,
      keep: true,
    });
  }

  function showStructureRefusal({ refusal, change, retry }: StructureRefused) {
    const axis = axisOf(change);
    if (refusal.code === 'LAST_LINE_NOT_EMPTY') {
      showToast(
        t(
          axis === 'row'
            ? 'editor.structure.lastRowsNotEmpty'
            : 'editor.structure.lastColumnsNotEmpty',
        ),
        undefined,
        backToGrid,
      );
      return;
    }
    if (refusal.code === 'FORMULA_TOO_LONG') {
      showToast(
        t('editor.structure.formulaTooLong', {
          address: cellAddress(refusal.row, refusal.column),
        }),
        undefined,
        backToGrid,
      );
      return;
    }
    if (refusal.code === 'UNDO_TOO_LARGE') {
      showToast(t('editor.structure.undoTooLarge'), undefined, backToGrid);
      return;
    }
    const shown = retry?.change ?? change;
    const author = refusal.changedBy.join(', ');
    const lines = { count: shown.count, lines: linesLabel(shown), author };
    const message =
      axis === 'row'
        ? author
          ? t('editor.structure.rowsChangedBy', lines)
          : t('editor.structure.rowsChanged', lines)
        : author
          ? t('editor.structure.columnsChangedBy', lines)
          : t('editor.structure.columnsChanged', lines);
    showToast(
      message,
      retry
        ? {
            label: t(
              axis === 'row'
                ? 'editor.structure.deleteRowsAnyway'
                : 'editor.structure.deleteColumnsAnyway',
              { count: retry.change.count },
            ),
            onSelect: () => {
              grid.focusActive();
              sheet.changeStructure(retry.change, {
                baseVersion: retry.version,
                addressedAt: retry.version,
              });
            },
          }
        : undefined,
      backToGrid,
    );
  }

  function showFormatsRefused({ count, changedBy }: FormatsRefused) {
    const author = changedBy.join(', ');
    showToast(
      author ? t('editor.formatConflict', { count, author }) : t('editor.formatDeleted', { count }),
      undefined,
      backToGrid,
    );
  }

  function showUndoIncomplete({ direction, skipped, refusal }: UndoOutcome) {
    const isUndo = direction === 'undo';
    const notice = (message: string) => showToast(message, undefined, backToGrid);
    if (!refusal) {
      const author = [...new Set(skipped.map(({ changedBy }) => changedBy))].join(', ');
      const count = skipped.length;
      notice(t(isUndo ? 'editor.undo.skipped' : 'editor.undo.skippedRedo', { count, author }));
    } else if (refusal.code === 'CHANGED_MEANWHILE') {
      const others = refusal.changedBy.filter((name) => name !== session.data?.name);
      notice(
        others.length === 0
          ? t(isUndo ? 'editor.undo.changedByYou' : 'editor.undo.changedByYouRedo')
          : t(isUndo ? 'editor.undo.changedBy' : 'editor.undo.changedByRedo', {
              author: others.join(', '),
            }),
      );
    } else if (refusal.code === 'UNDO_TOO_LARGE') {
      notice(t('editor.structure.undoTooLarge'));
    } else if (refusal.code === 'FORMULA_TOO_LONG') {
      notice(
        t('editor.structure.formulaTooLong', {
          address: cellAddress(refusal.row, refusal.column),
        }),
      );
    } else notice(t('editor.undo.lastLineNotEmpty'));
  }

  function forgetChangedRefusedCells() {
    const refused = refusedCells.current;
    let changed: Conflict | null = null;
    for (const [key, cell] of refused) {
      if (cell.deleted || !sheet.editedSince(cell.row, cell.column, cell.refusedAt)) continue;
      refused.delete(key);
      changed = { cells: [cell], changedBy: cell.changedBy, moved: false, operationId: '' };
    }
    if (!changed) return;
    if (refused.size === 0) dismissToast(CONFLICTS_NOTICE);
    else showRefusedCells(changed);
  }

  const sheet = useOpenSheet(
    id,
    (conflict) => {
      if (conflict.moved) showMoveConflict(conflict);
      else showJoinedConflicts(conflict);
    },
    showStructureRefusal,
    showUndoIncomplete,
    showForbiddenEdits,
    showFormatsRefused,
  );
  const view = useSyncExternalStore(sheet.subscribe, sheet.getView);
  const { header } = view;
  const grid = useGrid(sheet, true, showRefusal);
  useEffect(() => sheet.subscribe(forgetChangedRefusedCells));
  useEffect(() => sheet.onStructureChange(({ change }) => followRefusedCells(change)));
  const browserOnline = useBrowserOnline();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [sharingOpen, setSharingOpen] = useState(false);
  const [preview, setPreview] = useState<VersionEntry | null>(null);
  const [confirming, setConfirming] = useState(false);
  const closePreview = useCallback(() => setPreview(null), []);
  const scrollTop = useRef(0);
  const canStep = header !== null && header.role !== 'VIEWER' && !preview;
  const isConnected = !view.offline && !view.liveDown && browserOnline;
  useUndoKeys(canStep && isConnected, (direction) => sheet[direction]());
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

  const offline = view.offline || view.liveDown || !browserOnline;
  const canRestore = header.role !== 'VIEWER';

  const restore = () => {
    if (!preview) return;
    sheet.restoreVersion(preview.version);
    setConfirming(false);
    setPreview(null);
  };

  const saving = view.offline ? t('editor.offline') : slowSave ? t('editor.saving') : '';

  return (
    <main className="mb-4 flex max-w-none min-w-0 flex-col gap-2">
      <title>{`${header.name} – Gridly`}</title>
      {sharingOpen && header.role === 'OWNER' && (
        <ShareDialog
          sheetId={header.id}
          sheetName={header.name}
          onClose={() => setSharingOpen(false)}
        />
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link to="/">
          <Button>{t('editor.back')}</Button>
        </Link>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {canRestore && (
            <>
              <Tooltip text={t('editor.undo.undo')}>
                <Button
                  aria-label={t('editor.undo.undo')}
                  disabled={!canStep || offline || !view.canUndo}
                  onClick={sheet.undo}
                >
                  <Undo2 aria-hidden="true" className="size-5" />
                </Button>
              </Tooltip>
              <Tooltip text={t('editor.undo.redo')}>
                <Button
                  aria-label={t('editor.undo.redo')}
                  disabled={!canStep || offline || !view.canRedo}
                  onClick={sheet.redo}
                >
                  <Redo2 aria-hidden="true" className="size-5" />
                </Button>
              </Tooltip>
              {!preview && <FormatToolbar grid={grid} />}
            </>
          )}
          {header.role === 'OWNER' && (
            <Button onClick={() => setSharingOpen(true)}>
              <Share2 aria-hidden="true" className="size-5" />
              {t('sharing.open')}
            </Button>
          )}
          {!preview && <ExportButton sheet={sheet} sheetId={header.id} sheetName={header.name} />}
          <Button aria-expanded={historyOpen} onClick={() => setHistoryOpen((open) => !open)}>
            <History aria-hidden="true" className="size-5" />
            {t('history.open')}
          </Button>
        </div>
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-3 ">
        <h1 className="wrap-anywhere ">{header.name}</h1>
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
      <div className="flex min-w-0 flex-col gap-3 md:flex-row md:items-start">
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          {preview ? (
            <VersionPreview
              key={preview.version}
              sheetId={id}
              entry={preview}
              canRestore={canRestore}
              restoreDisabled={offline || preview.version === sheet.getVersion()}
              onRestore={() => setConfirming(true)}
              onClose={closePreview}
            />
          ) : (
            <>
              <FormulaBar grid={grid} />
              <SheetGrid
                grid={grid}
                rowCount={header.rowCount}
                label={header.name}
                offline={offline}
                scrollTop={scrollTop}
              />
            </>
          )}
        </div>
        {historyOpen && (
          <HistoryPanel
            sheetId={id}
            sheet={sheet}
            shown={preview?.version ?? null}
            onSelect={setPreview}
            onClose={() => {
              setHistoryOpen(false);
              setPreview(null);
            }}
          />
        )}
      </div>
      {preview && confirming && (
        <RestoreDialog
          version={preview.version}
          current={sheet.getVersion()}
          onConfirm={restore}
          onClose={() => setConfirming(false)}
        />
      )}
    </main>
  );
}
