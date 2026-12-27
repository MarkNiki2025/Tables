import { COLUMN_COUNT, nextRowCount } from '@gridly/shared/document';
import { columnName } from '@gridly/shared/formula';
import {
  defaultRangeExtractor,
  useVirtualizer,
  type Range,
  type Virtualizer,
} from '@tanstack/react-virtual';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from 'react';
import type { Grid } from '@features/sheet/hooks/useGrid';
import { useFitToWindow } from '@features/sheet/hooks/useFitToWindow';
import { useClipboard } from '@features/sheet/hooks/useClipboard';
import { useGridKeyboard } from '@features/sheet/hooks/useGridKeyboard';
import { cellPositionOf, useRangeDrag } from '@features/sheet/hooks/useRangeDrag';
import { isFormulaBar } from './CellInput';
import { ColumnResizer, ColumnSize } from './ColumnSizing';
import { revealCell } from '@features/sheet/utils/revealCell';
import { SheetCell } from './SheetCell';
import { StructureMenu, type MenuPlace } from './StructureMenu';
import { contains } from '@features/sheet/grid/selection';

interface SheetGridProps {
  grid: Grid;
  rowCount: number;
  label: string;
  offline: boolean;
  scrollTop?: RefObject<number>;
  isHighlighted?: (row: number, column: number) => boolean;
}

const ROW_HEIGHT = 36;
const OVERSCAN_ROWS = 10;
const ROWS_LEFT_BEFORE_GROWING = 50;
const ROW_HEADER_MIN_WIDTH = 48;
const DIGIT_WIDTH = 9;
const ROW_HEADER_PADDING = 17;
const columns = Array.from({ length: COLUMN_COUNT }, (_, column) => column);

function Spacer({ height }: { height: number }) {
  return (
    <tr aria-hidden="true">
      <td colSpan={COLUMN_COUNT + 1} className="p-0" style={{ height }} />
    </tr>
  );
}

export function SheetGrid({
  grid,
  rowCount,
  label,
  offline,
  scrollTop,
  isHighlighted,
}: SheetGridProps) {
  const { selection, editor } = grid;
  const viewport = useRef<HTMLDivElement>(null);
  const activeRow = useSyncExternalStore(selection.subscribe, () => selection.active().row);
  const revealRequest = useSyncExternalStore(selection.subscribe, selection.revealRequest);
  const activeColumn = useSyncExternalStore(selection.subscribe, () => selection.active().column);
  const editedRow = useSyncExternalStore(editor.subscribe, () => editor.current()?.row ?? null);
  const [scrolledRowCount, setScrolledRowCount] = useState(0);
  const [menuAt, setMenuAt] = useState<MenuPlace | null>(null);
  const shownRowCount = Math.max(rowCount, scrolledRowCount);
  const rowHeaderWidth = Math.max(
    ROW_HEADER_MIN_WIDTH,
    String(shownRowCount).length * DIGIT_WIDTH + ROW_HEADER_PADDING,
  );

  const keepActiveRow = useCallback(
    (range: Range) => {
      const kept = [activeRow, editedRow, revealRequest.position.row].filter(
        (row): row is number => row !== null && row < range.count,
      );
      const rows = new Set([...defaultRangeExtractor(range), ...kept]);
      return [...rows].sort((first, second) => first - second);
    },
    [activeRow, editedRow, revealRequest],
  );

  const growNearBottom = (instance: Virtualizer<HTMLDivElement, Element>) => {
    const lastRow = instance.range?.endIndex;
    const { count } = instance.options;
    if (lastRow === undefined || lastRow < count - ROWS_LEFT_BEFORE_GROWING) return;
    setScrolledRowCount((scrolled) => Math.max(scrolled, nextRowCount(count)));
  };

  const virtualizer = useVirtualizer({
    initialOffset: () => scrollTop?.current ?? 0,
    count: shownRowCount,
    getScrollElement: () => viewport.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: OVERSCAN_ROWS,
    rangeExtractor: keepActiveRow,
    onChange: growNearBottom,
  });

  useFitToWindow(viewport);

  useLayoutEffect(() => {
    if (viewport.current && scrollTop) viewport.current.scrollTop = scrollTop.current;
  }, [scrollTop]);

  const mountReveal = useRef(revealRequest);

  useEffect(() => {
    grid.setShownRowCount(shownRowCount);
  }, [grid, shownRowCount]);

  useEffect(() => {
    if (scrollTop?.current && revealRequest === mountReveal.current) return;
    const { row, column } = revealRequest.position;
    const cellAt = () =>
      viewport.current?.querySelector<HTMLTableCellElement>(`td[data-cell="${row}:${column}"]`);
    const mounted = cellAt();
    if (mounted) {
      revealCell(mounted);
      return;
    }
    virtualizer.scrollToIndex(row);
    const frame = requestAnimationFrame(() => {
      const cell = cellAt();
      if (cell) revealCell(cell);
    });
    return () => cancelAnimationFrame(frame);
  }, [revealRequest, virtualizer, scrollTop]);

  const rowsPerPage = () =>
    Math.max(1, Math.floor((viewport.current?.clientHeight ?? 0) / ROW_HEIGHT) - 1);
  const openMenuAtActiveCell = () => {
    if (!grid.canEdit()) return;
    const { row, column } = selection.active();
    const cell = viewport.current?.querySelector(`td[data-cell="${row}:${column}"]`);
    const box = cell?.getBoundingClientRect();
    setMenuAt(box ? { x: box.left, y: box.bottom } : { x: 0, y: 0 });
  };
  const handleKey = useGridKeyboard(grid, rowsPerPage, openMenuAtActiveCell);
  const startDrag = useRangeDrag(grid, viewport);
  const clipboard = useClipboard(grid);

  const rows: ReactNode[] = [];
  let renderedEnd = 0;
  for (const item of virtualizer.getVirtualItems()) {
    if (item.start > renderedEnd)
      rows.push(<Spacer key={`gap-${item.index}`} height={item.start - renderedEnd} />);
    rows.push(
      <tr
        key={item.key}
        ref={virtualizer.measureElement}
        data-index={item.index}
        data-row={item.index}
        aria-rowindex={item.index + 2}
      >
        <th
          scope="row"
          className="sticky left-0 z-10 border-r border-b border-line bg-canvas px-2 font-semibold text-quiet"
        >
          {item.index + 1}
        </th>
        {columns.map((column) => (
          <SheetCell
            key={column}
            grid={grid}
            row={item.index}
            column={column}
            highlighted={isHighlighted?.(item.index, column) ?? false}
            fillable={grid.canEdit()}
          />
        ))}
      </tr>,
    );
    renderedEnd = item.end;
  }
  const totalSize = virtualizer.getTotalSize();
  if (totalSize > renderedEnd) rows.push(<Spacer key="gap-end" height={totalSize - renderedEnd} />);

  return (
    <div
      ref={viewport}
      data-grid-viewport
      onScroll={(event) => {
        if (scrollTop) scrollTop.current = event.currentTarget.scrollTop;
      }}
      onFocus={() => grid.shareSelection(true)}
      onBlur={(event) => {
        const next = event.relatedTarget;
        const stays = next instanceof Node && event.currentTarget.contains(next);
        if (!stays && !isFormulaBar(next)) grid.shareSelection(false);
      }}
      className="max-h-[calc(100dvh-20rem)] min-h-64 overflow-auto rounded-lg border border-line bg-surface"
    >
      <table
        role="grid"
        aria-label={label}
        aria-multiselectable="true"
        aria-readonly={!grid.canEdit()}
        aria-rowcount={shownRowCount + 1}
        className="w-0 table-fixed border-separate border-spacing-0 text-sm"
      >
        <colgroup>
          <col style={{ width: rowHeaderWidth }} />
          {columns.map((column) => (
            <ColumnSize key={column} sheet={grid.sheet} column={column} />
          ))}
        </colgroup>
        <thead>
          <tr aria-rowindex={1}>
            <td className="sticky top-0 left-0 z-30 border-r border-b border-line bg-canvas" />
            {columns.map((column) => (
              <th
                key={column}
                scope="col"
                aria-label={columnName(column)}
                className="sticky top-0 z-20 border-r border-b border-line bg-canvas px-2 py-1 font-semibold text-quiet"
              >
                {columnName(column)}
                {grid.canEdit() && (
                  <ColumnResizer
                    sheet={grid.sheet}
                    column={column}
                    tabIndex={column === activeColumn ? 0 : -1}
                  />
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody
          onKeyDown={handleKey}
          {...clipboard}
          onMouseDown={startDrag}
          onContextMenu={(event) => {
            const position = cellPositionOf(event.target);
            if (!position || !grid.canEdit()) return;
            if (editor.isEditing(position.row, position.column)) return;
            event.preventDefault();
            if (editor.current() && grid.save()) return;
            if (!contains(selection.range(), position.row, position.column)) grid.moveTo(position);
            setMenuAt({ x: event.clientX, y: event.clientY });
          }}
          onDoubleClick={(event) => {
            if (!editor.current() && cellPositionOf(event.target)) grid.startEditing('changing');
          }}
        >
          {rows}
        </tbody>
      </table>
      {menuAt && (
        <StructureMenu
          grid={grid}
          at={menuAt}
          offline={offline}
          onClose={() => {
            setMenuAt(null);
            grid.focusActive();
          }}
        />
      )}
    </div>
  );
}
