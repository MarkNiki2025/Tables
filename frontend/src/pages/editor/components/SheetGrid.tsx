import { COLUMN_COUNT } from '@gridly/shared/document';
import { defaultRangeExtractor, useVirtualizer, type Range } from '@tanstack/react-virtual';
import { useCallback, useRef, useState, type FocusEvent, type ReactNode } from 'react';
import { columnName } from '@/sheet/address';
import type { OpenSheet } from '@/sheet/openSheet';
import { SheetCell } from './SheetCell';

interface SheetGridProps {
  sheet: OpenSheet;
  rowCount: number;
  editable: boolean;
  label: string;
}

const ROW_HEIGHT = 36;
const OVERSCAN_ROWS = 10;
const columns = Array.from({ length: COLUMN_COUNT }, (_, column) => column);

function rowOf(target: EventTarget): number | null {
  if (!(target instanceof Element)) return null;
  const row = target.closest<HTMLElement>('[data-row]')?.dataset.row;
  return row === undefined ? null : Number(row);
}

function Spacer({ height }: { height: number }) {
  return (
    <tr aria-hidden="true">
      <td colSpan={COLUMN_COUNT + 1} className="p-0" style={{ height }} />
    </tr>
  );
}

export function SheetGrid({ sheet, rowCount, editable, label }: SheetGridProps) {
  const viewport = useRef<HTMLDivElement>(null);
  const [activeRow, setActiveRow] = useState<number | null>(null);

  const keepActiveRow = useCallback(
    (range: Range) => {
      const rows = defaultRangeExtractor(range);
      if (activeRow === null || activeRow >= range.count || rows.includes(activeRow)) return rows;
      return [...rows, activeRow].sort((first, second) => first - second);
    },
    [activeRow],
  );

  const virtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => viewport.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: OVERSCAN_ROWS,
    rangeExtractor: keepActiveRow,
  });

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
          className="sticky left-0 z-10 w-12 min-w-12 border-r border-b border-line bg-canvas px-2 font-semibold text-quiet"
        >
          {item.index + 1}
        </th>
        {columns.map((column) => (
          <SheetCell
            key={column}
            sheet={sheet}
            row={item.index}
            column={column}
            editable={editable}
          />
        ))}
      </tr>,
    );
    renderedEnd = item.end;
  }
  const totalSize = virtualizer.getTotalSize();
  if (totalSize > renderedEnd) rows.push(<Spacer key="gap-end" height={totalSize - renderedEnd} />);

  const rememberRow = (event: FocusEvent) => {
    const row = rowOf(event.target);
    if (row !== null) setActiveRow(row);
  };

  return (
    <div
      ref={viewport}
      data-grid-viewport
      className="max-h-[calc(100dvh-20rem)] min-h-64 overflow-auto rounded-lg border border-line bg-surface"
    >
      <table
        aria-label={label}
        aria-rowcount={rowCount + 1}
        className="border-separate border-spacing-0 text-sm"
      >
        <thead>
          <tr aria-rowindex={1}>
            <td className="sticky top-0 left-0 z-30 w-12 min-w-12 border-r border-b border-line bg-canvas" />
            {columns.map((column) => (
              <th
                key={column}
                scope="col"
                className="sticky top-0 z-20 border-r border-b border-line bg-canvas px-2 py-1 font-semibold text-quiet"
              >
                {columnName(column)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody onFocus={rememberRow}>{rows}</tbody>
      </table>
    </div>
  );
}
