import type { StructureChange } from '@gridly/shared/contracts';
import { axisOf, COLUMN_COUNT, linesAfter, positionAfter } from '@gridly/shared/document';

export interface CellPosition {
  row: number;
  column: number;
}

export interface CellRange {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

export type CellMark = string;

export interface RevealRequest {
  position: CellPosition;
}

export interface SheetSelection {
  subscribe: (listener: () => void) => () => void;
  active: () => CellPosition;
  corner: () => CellPosition;
  range: () => CellRange;
  isActive: (row: number, column: number) => boolean;
  markAt: (row: number, column: number) => CellMark;
  select: (position: CellPosition, extend?: boolean) => void;
  selectRange: (anchor: CellPosition, corner: CellPosition) => void;
  revealRequest: () => RevealRequest;
  reveal: (position: CellPosition) => void;
  wantsFocus: () => boolean;
  setWantsFocus: (wanted: boolean) => void;
  cutRange: () => CellRange | null;
  setCut: (range: CellRange | null) => void;
  cutEdgesAt: (row: number, column: number) => string;
  fillArea: () => CellRange | null;
  setFillArea: (area: CellRange | null) => void;
  fillEdgesAt: (row: number, column: number) => string;
  follow: (change: StructureChange, rowCount: number) => void;
}

export function clampPosition({ row, column }: CellPosition, rowCount: number): CellPosition {
  return {
    row: Math.min(Math.max(row, 0), rowCount - 1),
    column: Math.min(Math.max(column, 0), COLUMN_COUNT - 1),
  };
}

export function rangeOf(anchor: CellPosition, corner: CellPosition): CellRange {
  return {
    top: Math.min(anchor.row, corner.row),
    left: Math.min(anchor.column, corner.column),
    bottom: Math.max(anchor.row, corner.row),
    right: Math.max(anchor.column, corner.column),
  };
}

export function contains(range: CellRange, row: number, column: number): boolean {
  return row >= range.top && row <= range.bottom && column >= range.left && column <= range.right;
}

function edgesAt(range: CellRange, row: number, column: number): string {
  return [
    row === range.top ? 't' : '',
    column === range.right ? 'r' : '',
    row === range.bottom ? 'b' : '',
    column === range.left ? 'l' : '',
  ].join('');
}

export function createSelection(): SheetSelection {
  const listeners = new Set<() => void>();
  let anchor: CellPosition = { row: 0, column: 0 };
  let corner: CellPosition = anchor;
  let range = rangeOf(anchor, corner);
  let focusWanted = false;
  let revealed: RevealRequest = { position: anchor };
  let cut: CellRange | null = null;
  let filling: CellRange | null = null;

  function notify() {
    for (const listener of listeners) listener();
  }

  function change(nextAnchor: CellPosition, nextCorner: CellPosition) {
    anchor = nextAnchor;
    corner = nextCorner;
    range = rangeOf(anchor, corner);
    notify();
  }

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    active: () => anchor,
    corner: () => corner,
    range: () => range,
    isActive: (row, column) => anchor.row === row && anchor.column === column,
    markAt(row, column) {
      if (!contains(range, row, column)) return '';
      const single = range.top === range.bottom && range.left === range.right;
      const kind = anchor.row === row && anchor.column === column ? 'active' : 'selected';
      if (single) return `${kind} trbl`;
      const edges = edgesAt(range, row, column);
      return edges === '' ? kind : `${kind} ${edges}`;
    },
    select(position, extend = false) {
      revealed = { position };
      if (extend) change(anchor, position);
      else change(position, position);
    },
    revealRequest: () => revealed,
    reveal(position) {
      revealed = { position };
      notify();
    },
    selectRange: (nextAnchor, nextCorner) => change(nextAnchor, nextCorner),
    wantsFocus: () => focusWanted,
    setWantsFocus(wanted) {
      focusWanted = wanted;
    },
    cutRange: () => cut,
    setCut(next) {
      cut = next;
      notify();
    },
    fillArea: () => filling,
    setFillArea(next) {
      filling = next;
      notify();
    },
    follow(structureChange, rowCount) {
      filling = null;
      const spot = clampPosition({ row: range.top, column: range.left }, rowCount);
      const next = rangeAfter(structureChange, range) ?? {
        top: spot.row,
        left: spot.column,
        bottom: spot.row,
        right: spot.column,
      };
      const moved = positionAfter(structureChange, anchor);
      const nextAnchor =
        moved && contains(next, moved.row, moved.column)
          ? moved
          : { row: next.top, column: next.left };
      cut = cut && rangeAfter(structureChange, cut);
      revealed = { position: nextAnchor };
      change(nextAnchor, {
        row: nextAnchor.row === next.top ? next.bottom : next.top,
        column: nextAnchor.column === next.left ? next.right : next.left,
      });
    },
    fillEdgesAt: (row, column) =>
      filling !== null && contains(filling, row, column) ? edgesAt(filling, row, column) : '',
    cutEdgesAt: (row, column) =>
      cut !== null && contains(cut, row, column) ? edgesAt(cut, row, column) : '',
  };
}

export function rangeAfter(change: StructureChange, range: CellRange): CellRange | null {
  if (axisOf(change) === 'row') {
    const rows = linesAfter(change, { first: range.top, last: range.bottom });
    return rows && { ...range, top: rows.first, bottom: rows.last };
  }
  const columns = linesAfter(change, { first: range.left, last: range.right });
  return columns && { ...range, left: columns.first, right: columns.last };
}
