import { memo, useEffect, useRef, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import type { Grid } from '@features/sheet/hooks/useGrid';
import { cellAddress } from '@entities/sheet/cell/address';
import { referenceMarksAt } from '@features/sheet/grid/draftReferences';
import { CellContent } from './CellContent';
import { CellInput } from './CellInput';
import { CellSelection } from './CellSelection';
import { FillHandle } from './FillHandle';
import { ReferenceFrames } from './ReferenceFrames';
import { RemoteCursors } from './RemoteCursors';

interface SheetCellProps {
  grid: Grid;
  row: number;
  column: number;
  highlighted: boolean;
  fillable: boolean;
}

export const SheetCell = memo(function SheetCell({
  grid,
  row,
  column,
  highlighted,
  fillable,
}: SheetCellProps) {
  const { t } = useTranslation();
  const { sheet, selection, editor } = grid;
  const mark = useSyncExternalStore(selection.subscribe, () => selection.markAt(row, column));
  const cutEdges = useSyncExternalStore(selection.subscribe, () =>
    selection.cutEdgesAt(row, column),
  );
  const fillEdges = useSyncExternalStore(selection.subscribe, () =>
    selection.fillEdgesAt(row, column),
  );
  const editing = useSyncExternalStore(editor.subscribe, () => editor.isEditing(row, column));
  const references = useSyncExternalStore(editor.subscribe, () =>
    referenceMarksAt(grid.draftReferences(), row, column),
  );
  const cell = useRef<HTMLTableCellElement>(null);
  const active = mark.startsWith('active');
  const [, edges = ''] = mark.split(' ');
  const isFillCorner = fillable && edges.includes('r') && edges.includes('b');
  const showsFillHandle = useSyncExternalStore(
    editor.subscribe,
    () => isFillCorner && editor.current() === null,
  );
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
      data-changed={highlighted || undefined}
      className="relative h-9 border-r border-b border-line p-0 outline-none data-changed:bg-accent/20"
    >
      <span id={`cell-${address}`} className="sr-only">
        {`${label}:`}
      </span>
      {editing ? (
        <CellInput grid={grid} label={label} problemId={`formula-problem-${address}`} />
      ) : (
        <CellContent sheet={sheet} row={row} column={column} id={`cell-content-${address}`} />
      )}
      <RemoteCursors presence={sheet.presence} row={row} column={column} />
      <CellSelection mark={mark} cutEdges={cutEdges} fillEdges={fillEdges} />
      <ReferenceFrames marks={references} />
      {showsFillHandle && <FillHandle />}
    </td>
  );
});
