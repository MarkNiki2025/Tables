import { COLUMN_COUNT } from '@gridly/shared/document';
import { useRef, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import type { Grid } from './useGrid';

const ARROWS: Record<string, [number, number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

function isCharacter(event: KeyboardEvent): boolean {
  const altGraph = event.ctrlKey && event.altKey;
  const shortcut = event.metaKey || ((event.ctrlKey || event.altKey) && !altGraph);
  return event.key.length === 1 && !shortcut;
}

export function useGridKeyboard(grid: Grid, rowsPerPage: () => number, openMenu: () => void) {
  const tabLeavesGrid = useRef(false);

  return (event: KeyboardEvent) => {
    const { selection } = grid;
    const shift = event.shiftKey;
    const command = event.ctrlKey || event.metaKey;
    const from = shift ? selection.corner() : selection.active();
    const arrow = ARROWS[event.key];
    const handled = () => {
      event.preventDefault();
      tabLeavesGrid.current = false;
    };

    if (arrow) {
      handled();
      grid.moveBy(arrow[0], arrow[1], shift);
    } else if (event.key === 'Tab') {
      if (tabLeavesGrid.current) {
        tabLeavesGrid.current = false;
        return;
      }
      handled();
      grid.moveBy(0, shift ? -1 : 1);
    } else if (event.key === 'Enter') {
      handled();
      if (shift) grid.moveBy(-1, 0);
      else grid.startEditing('changing');
    } else if (event.key === 'ContextMenu' || (shift && event.key === 'F10')) {
      handled();
      openMenu();
    } else if (event.key === 'F2') {
      handled();
      grid.startEditing('changing');
    } else if (event.key === 'Home') {
      handled();
      grid.moveTo(command ? { row: 0, column: 0 } : { row: from.row, column: 0 }, shift);
    } else if (event.key === 'End') {
      handled();
      grid.moveTo(
        command ? grid.lastFilledCell() : { row: from.row, column: COLUMN_COUNT - 1 },
        shift,
      );
    } else if (event.key === 'PageDown' || event.key === 'PageUp') {
      handled();
      grid.moveBy(event.key === 'PageDown' ? rowsPerPage() : -rowsPerPage(), 0, shift);
    } else if (command && event.key.toLowerCase() === 'a') {
      handled();
      selection.selectRange(
        { row: 0, column: 0 },
        { row: grid.shownRowCount() - 1, column: COLUMN_COUNT - 1 },
      );
    } else if (
      command &&
      !shift &&
      !event.altKey &&
      (event.code === 'KeyD' || event.code === 'KeyR') &&
      grid.canEdit()
    ) {
      handled();
      grid.fillSelection(event.code === 'KeyD' ? 'down' : 'right');
    } else if (
      command &&
      !shift &&
      !event.altKey &&
      (event.code === 'KeyB' || event.code === 'KeyI') &&
      grid.canEdit()
    ) {
      handled();
      if (event.code === 'KeyB') grid.toggleFormat('bold', true);
      else grid.toggleFormat('italic', true);
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      handled();
      grid.clearSelected();
    } else if (event.key === 'Escape') {
      grid.cancelCut();
      tabLeavesGrid.current = true;
    } else if (isCharacter(event) && grid.canEdit()) {
      tabLeavesGrid.current = false;
      flushSync(() => grid.startEditing('typing', ''));
    }
  };
}
