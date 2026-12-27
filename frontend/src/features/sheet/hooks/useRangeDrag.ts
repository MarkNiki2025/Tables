import type { MouseEvent as ReactMouseEvent, RefObject } from 'react';
import { addressOf } from '@entities/sheet/cell/address';
import { fillArea } from '@features/sheet/grid/fillCells';
import type { CellPosition } from '@features/sheet/grid/selection';
import type { Grid } from './useGrid';

const EDGE = 32;
const SCROLL_STEP = 24;
const SCROLL_INTERVAL_MS = 50;

export function cellPositionOf(target: EventTarget | null): CellPosition | null {
  if (!(target instanceof Element)) return null;
  const key = target.closest<HTMLElement>('td[data-cell]')?.dataset.cell;
  return key === undefined ? null : addressOf(key);
}

function insideCells(element: HTMLElement | null, point: { x: number; y: number }) {
  if (!element) return point;
  const box = element.getBoundingClientRect();
  const headerHeight = element.querySelector('thead')?.getBoundingClientRect().height ?? 0;
  const rowHeaderWidth = element.querySelector('tbody th')?.getBoundingClientRect().width ?? 0;
  const clamp = (value: number, low: number, high: number) =>
    Math.min(Math.max(value, low), Math.max(low, high));
  return {
    x: clamp(point.x, box.left + rowHeaderWidth + 1, box.left + element.clientWidth - 2),
    y: clamp(point.y, box.top + headerHeight + 1, box.top + element.clientHeight - 2),
  };
}

function edgeStep(position: number, start: number, end: number): number {
  if (position < start + EDGE) return -SCROLL_STEP;
  if (position > end - EDGE) return SCROLL_STEP;
  return 0;
}

export function useRangeDrag(grid: Grid, viewport: RefObject<HTMLElement | null>) {
  function follow(
    event: ReactMouseEvent,
    onOver: (position: CellPosition) => void,
    onRelease?: () => void,
  ) {
    let pointer = { x: event.clientX, y: event.clientY };
    const reachPointer = () => {
      const { x, y } = insideCells(viewport.current, pointer);
      const target = document.elementFromPoint?.(x, y) ?? null;
      const over = cellPositionOf(target);
      if (over) onOver(over);
    };
    const scrollNearEdge = () => {
      const element = viewport.current;
      if (!element) return;
      const box = element.getBoundingClientRect();
      element.scrollTop += edgeStep(pointer.y, box.top, box.bottom);
      element.scrollLeft += edgeStep(pointer.x, box.left, box.right);
      reachPointer();
    };
    let timer: ReturnType<typeof setInterval> | undefined;
    const move = (moved: MouseEvent) => {
      pointer = { x: moved.clientX, y: moved.clientY };
      timer ??= setInterval(scrollNearEdge, SCROLL_INTERVAL_MS);
      reachPointer();
    };
    const stop = () => {
      clearInterval(timer);
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', stop);
      onRelease?.();
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', stop);
  }

  return (event: ReactMouseEvent) => {
    if (event.button !== 0) return;
    if (event.target instanceof Element && event.target.closest('[data-fill-handle]')) {
      event.preventDefault();
      const { selection } = grid;
      follow(
        event,
        (over) => selection.setFillArea(fillArea(selection.range(), over)),
        () => {
          const area = selection.fillArea();
          selection.setFillArea(null);
          if (area) grid.fill(selection.range(), area);
        },
      );
      return;
    }
    const position = cellPositionOf(event.target);
    if (!position || grid.editor.isEditing(position.row, position.column)) return;
    event.preventDefault();
    if (grid.pickReference(position, position)) {
      follow(event, (over) => grid.pickReference(position, over));
      return;
    }
    if (grid.editor.current() && grid.save()) return;
    grid.moveTo(position, event.shiftKey);
    grid.focusActive();

    follow(event, (over) => grid.selection.select(over, true));
  };
}
