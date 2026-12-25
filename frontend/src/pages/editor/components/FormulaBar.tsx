import { CONTENT_MAX_LENGTH } from '@gridly/shared/document';
import { useSyncExternalStore, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { Grid } from '@pages/editor/hooks/useGrid';
import { cellAddress } from '@/sheet/address';
import { pointAt } from './CellInput';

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

  function finish(field: HTMLInputElement, rows: number, columns: number) {
    const problem = grid.save();
    if (problem) pointAt(field, problem);
    else grid.moveBy(rows, columns);
  }

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (!grid.editor.current()) return;
    const field = event.currentTarget;
    if (event.key === 'Escape') {
      event.preventDefault();
      grid.cancel();
      grid.focusActive();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      finish(field, event.shiftKey ? -1 : 1, 0);
    } else if (event.key === 'Tab') {
      event.preventDefault();
      finish(field, 0, event.shiftKey ? -1 : 1);
    }
  }

  return (
    <div
      data-formula-bar
      className="flex items-stretch overflow-hidden rounded-lg border border-line bg-surface text-sm"
    >
      <div
        data-cell-name
        className="flex w-24 shrink-0 items-center border-r border-line px-3 font-semibold"
      >
        <span className="sr-only">{`${t('editor.cellName')}: `}</span>
        {name}
      </div>
      <span aria-hidden="true" className="flex items-center px-3 text-quiet italic">
        fx
      </span>
      <input
        aria-label={t('editor.formulaBar')}
        value={editingActive ? open.draft : content}
        readOnly={!grid.canEdit()}
        maxLength={CONTENT_MAX_LENGTH}
        onFocus={() => {
          selection.setWantsFocus(false);
          grid.startEditingInBar();
        }}
        onChange={(event) => {
          if (!grid.editor.current()) grid.startEditingInBar();
          editor.update({ draft: event.target.value, problem: null });
        }}
        onKeyDown={handleKey}
        onBlur={(event) => {
          const next = event.relatedTarget;
          const intoCell = next instanceof Element && next.closest('[data-cell]') !== null;
          if (!intoCell) grid.save();
        }}
        className="min-w-0 flex-1 bg-surface px-2 py-2 outline-none"
      />
    </div>
  );
}
