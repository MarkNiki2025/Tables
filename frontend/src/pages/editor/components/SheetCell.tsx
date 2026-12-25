import { memo, useEffect, useRef, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import type { Grid } from '@pages/editor/hooks/useGrid';
import { cellAddress } from '@/sheet/address';
import { CellContent } from './CellContent';
import { CellInput } from './CellInput';
import { CellSelection } from './CellSelection';
import { RemoteCursors } from './RemoteCursors';

interface SheetCellProps {
  grid: Grid;
  row: number;
  column: number;
}

export const SheetCell = memo(function SheetCell({ grid, row, column }: SheetCellProps) {
  const { t } = useTranslation();
  const { sheet, selection, editor } = grid;
  const mark = useSyncExternalStore(selection.subscribe, () => selection.markAt(row, column));
  const cutEdges = useSyncExternalStore(selection.subscribe, () =>
    selection.cutEdgesAt(row, column),
  );
  const editing = useSyncExternalStore(editor.subscribe, () => editor.isEditing(row, column));
  const cell = useRef<HTMLTableCellElement>(null);
  const active = mark.startsWith('active');
  const address = cellAddress(row, column);
  const label = t('editor.cell', { address });

  useEffect(() => {
    const element = cell.current;
    if (!active || editing || !selection.wantsFocus() || !element) return;
    if (document.activeElement !== element) element.focus({ preventScroll: true });
  }, [active, editing, selection]);

  return (
    <td
      ref={cell}
      role="gridcell"
      data-cell={`${row}:${column}`}
      aria-colindex={column + 2}
      aria-selected={mark !== ''}
      aria-labelledby={`cell-${address} cell-content-${address}`}
      tabIndex={active ? 0 : -1}
      className="relative h-9 min-w-28 max-w-60 border-r border-b border-line p-0 outline-none"
      onFocus={() => sheet.select({ row, column })}
      onBlur={(event) => {
        const next = event.relatedTarget;
        if (!(next instanceof Element) || !next.closest('[data-grid-viewport]')) sheet.select(null);
      }}
    >
      <span id={`cell-${address}`} className="sr-only">
        {`${label}:`}
      </span>
      {editing ? (
        <CellInput grid={grid} label={label} problemId={`formula-problem-${address}`} />
      ) : (
        <CellContent sheet={sheet} row={row} column={column} id={`cell-content-${address}`} />
      )}
      <CellSelection mark={mark} cutEdges={cutEdges} />
      <RemoteCursors presence={sheet.presence} row={row} column={column} />
    </td>
  );
});
