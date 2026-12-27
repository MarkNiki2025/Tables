import { useSyncExternalStore, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { handleEditorKey } from '@features/sheet/hooks/editorKeys';
import type { Grid } from '@features/sheet/hooks/useGrid';
import { cellAddress } from '@entities/sheet/cell/address';
import { FormulaInput } from './FormulaInput';

export function FormulaBar({ grid }: { grid: Grid }) {
  const { t } = useTranslation();
  const { selection, editor, sheet } = grid;
  const range = useSyncExternalStore(selection.subscribe, selection.range);
  const active = useSyncExternalStore(selection.subscribe, selection.active);
  const open = useSyncExternalStore(editor.subscribe, editor.current);
  const content = useSyncExternalStore(sheet.subscribe, () =>
    grid.localContentAt(active.row, active.column),
  );
  const editingActive = open?.row === active.row && open.column === active.column;
  const single = range.top === range.bottom && range.left === range.right;
  const name = single
    ? cellAddress(active.row, active.column)
    : `${cellAddress(range.top, range.left)}:${cellAddress(range.bottom, range.right)}`;

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (grid.editor.current()) handleEditorKey(grid, event, false);
  }

  return (
    <div
      data-formula-bar
      className="flex items-stretch rounded-lg border border-line bg-surface text-sm"
    >
      <div
        data-cell-name
        className="flex w-24 shrink-0 items-center rounded-l-lg border-r border-line px-3 font-semibold"
      >
        <span className="sr-only">{`${t('editor.cellName')}: `}</span>
        {name}
      </div>
      <span aria-hidden="true" className="flex items-center px-3 text-quiet italic">
        fx
      </span>
      <FormulaInput
        grid={grid}
        place="bar"
        wrapperClassName="min-w-0 flex-1 rounded-r-lg"
        aria-label={t('editor.formulaBar')}
        value={editingActive ? open.draft : content}
        colored={editingActive}
        readOnly={!grid.canEdit()}
        onFocus={() => {
          grid.shareSelection(true);
          selection.setWantsFocus(false);
          grid.startEditingInBar();
        }}
        onBeforeDraft={() => {
          if (!grid.editor.current()) grid.startEditingInBar();
        }}
        onKeyDown={handleKey}
        onBlur={(event) => {
          const next = event.relatedTarget;
          const intoCell = next instanceof Element && next.closest('[data-cell]') !== null;
          if (!intoCell) grid.save();
          const intoGrid = next instanceof Element && next.closest('[data-grid-viewport]') !== null;
          if (!intoGrid) grid.shareSelection(false);
        }}
        className="w-full rounded-r-lg px-2 py-2 outline-none"
      />
    </div>
  );
}
