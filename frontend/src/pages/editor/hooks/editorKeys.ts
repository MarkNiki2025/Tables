import type { FormulaProblem } from '@gridly/shared/formula';
import type { KeyboardEvent } from 'react';
import type { Grid } from './useGrid';

const ARROWS: Record<string, [number, number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

export function pointAt(field: HTMLInputElement | null, problem: FormulaProblem) {
  if (!field) return;
  const position = problem.code === 'FORMULA_SYNTAX' ? problem.position : field.value.length;
  field.setSelectionRange(position, position);
}

function finish(grid: Grid, field: HTMLInputElement, rows: number, columns: number) {
  const problem = grid.save();
  if (problem) pointAt(field, problem);
  else grid.moveBy(rows, columns);
}

export function handleEditorKey(
  grid: Grid,
  event: KeyboardEvent<HTMLInputElement>,
  arrowsMove: boolean,
) {
  const field = event.currentTarget;
  const arrow = arrowsMove ? ARROWS[event.key] : undefined;
  if (event.key === 'Escape') {
    event.preventDefault();
    grid.cancel();
    grid.focusActive();
  } else if (event.key === 'Enter') {
    event.preventDefault();
    finish(grid, field, event.shiftKey ? -1 : 1, 0);
  } else if (event.key === 'Tab') {
    event.preventDefault();
    finish(grid, field, 0, event.shiftKey ? -1 : 1);
  } else if (arrow) {
    event.preventDefault();
    finish(grid, field, ...arrow);
  }
}
