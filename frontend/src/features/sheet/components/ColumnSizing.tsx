import { COLUMN_WIDTH_DEFAULT, COLUMN_WIDTH_MAX, COLUMN_WIDTH_MIN } from '@gridly/shared/document';
import { columnName } from '@gridly/shared/formula';
import {
  useRef,
  useSyncExternalStore,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useTranslation } from 'react-i18next';
import type { OpenSheet } from '@entities/sheet/store/openSheet';

const KEY_STEP_PX = 10;

interface ColumnProps {
  sheet: OpenSheet;
  column: number;
}

function useColumnWidth(sheet: OpenSheet, column: number): number {
  return useSyncExternalStore(
    sheet.subscribe,
    () => sheet.getColumnWidth(column) ?? COLUMN_WIDTH_DEFAULT,
  );
}

export function ColumnSize({ sheet, column }: ColumnProps) {
  const width = useColumnWidth(sheet, column);
  return <col data-column={column} style={{ width }} />;
}

export function ColumnResizer({ sheet, column, tabIndex }: ColumnProps & { tabIndex: 0 | -1 }) {
  const { t } = useTranslation();
  const width = useColumnWidth(sheet, column);
  const preview = useRef<number | null>(null);
  const dragStart = useRef<number | null>(null);
  const label = t('format.width', { column: columnName(column) });

  function show(handle: HTMLElement, shown: number) {
    const col = handle.closest('table')?.querySelector<HTMLElement>(`col[data-column="${column}"]`);
    if (col) col.style.width = `${shown}px`;
    handle.setAttribute('aria-valuenow', String(shown));
  }

  function resize(handle: HTMLElement, wanted: number) {
    preview.current = Math.round(Math.min(Math.max(wanted, COLUMN_WIDTH_MIN), COLUMN_WIDTH_MAX));
    show(handle, preview.current);
  }

  function commit() {
    const chosen = preview.current;
    preview.current = null;
    dragStart.current = null;
    if (chosen === null || chosen === width) return;
    sheet.setColumnWidth(column, chosen === COLUMN_WIDTH_DEFAULT ? null : chosen);
  }

  function cancel(handle: HTMLElement) {
    preview.current = null;
    dragStart.current = null;
    show(handle, width);
  }

  function startDrag(event: ReactPointerEvent<HTMLElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragStart.current = event.clientX - width;
  }

  function handleKey(event: KeyboardEvent<HTMLElement>) {
    const steps: Partial<Record<string, number>> = {
      ArrowLeft: -KEY_STEP_PX,
      ArrowRight: KEY_STEP_PX,
    };
    const step = steps[event.key];
    if (step !== undefined) {
      event.preventDefault();
      resize(event.currentTarget, (preview.current ?? width) + step);
    } else if (event.key === 'Escape') cancel(event.currentTarget);
  }

  return (
    <span
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={width}
      aria-valuemin={COLUMN_WIDTH_MIN}
      aria-valuemax={COLUMN_WIDTH_MAX}
      tabIndex={tabIndex}
      onPointerDown={startDrag}
      onPointerMove={(event) => {
        if (dragStart.current === null) return;
        resize(event.currentTarget, event.clientX - dragStart.current);
      }}
      onPointerUp={commit}
      onPointerCancel={(event) => cancel(event.currentTarget)}
      onKeyDown={handleKey}
      onKeyUp={(event) => {
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') commit();
      }}
      onBlur={commit}
      className="absolute top-0 right-0 bottom-0 w-2 cursor-col-resize touch-none hover:bg-selection/50 focus-visible:bg-selection"
    />
  );
}
