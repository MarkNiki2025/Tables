import type { MouseEvent as ReactMouseEvent, RefObject } from 'react';
import { addressOf } from '@/sheet/cellKey';
import type { CellPosition } from '@/sheet/selection';
import type { Grid } from './useGrid';

const EDGE = 32;
const SCROLL_STEP = 24;
const SCROLL_INTERVAL_MS = 50;

export function cellPositionOf(target: EventTarget | null): CellPosition | null {
  if (!(target instanceof Element)) return null;
  const key = target.closest<HTMLElement>('td[data-cell]')?.dataset.cell;
  return key === undefined ? null : addressOf(key);
}

function edgeStep(position: number, start: number, end: number): number {
  if (position < start + EDGE) return -SCROLL_STEP;
  if (position > end - EDGE) return SCROLL_STEP;
  return 0;
}

export function useRangeDrag(grid: Grid, viewport: RefObject<HTMLElement | null>) {
  return (event: ReactMouseEvent) => {
    if (event.button !== 0) return;
    const position = cellPositionOf(event.target);
    if (!position || grid.editor.isEditing(position.row, position.column)) return;
    event.preventDefault();
    if (grid.editor.current() && grid.save()) return;
    grid.moveTo(position, event.shiftKey);
    grid.focusActive();

    let pointer = { x: event.clientX, y: event.clientY };
    const extendToPointer = () => {
      const target = document.elementFromPoint?.(pointer.x, pointer.y) ?? null;
      const over = cellPositionOf(target);
      if (over) grid.selection.select(over, true);
    };
    const scrollNearEdge = () => {
      const element = viewport.current;
      if (!element) return;
      const box = element.getBoundingClientRect();
      element.scrollTop += edgeStep(pointer.y, box.top, box.bottom);
      element.scrollLeft += edgeStep(pointer.x, box.left, box.right);
      extendToPointer();
    };
    let timer: ReturnType<typeof setInterval> | undefined;
    const move = (moved: MouseEvent) => {
      pointer = { x: moved.clientX, y: moved.clientY };
      timer ??= setInterval(scrollNearEdge, SCROLL_INTERVAL_MS);
      extendToPointer();
    };
    const stop = () => {
      clearInterval(timer);
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', stop);
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', stop);
  };
}
