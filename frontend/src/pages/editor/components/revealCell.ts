export function revealCell(cell: HTMLTableCellElement) {
  const viewport = cell.closest<HTMLElement>('[data-grid-viewport]');
  const header = viewport?.querySelector('thead th');
  const rowHeader = cell.parentElement?.firstElementChild;
  if (!viewport || !header || !(rowHeader instanceof HTMLElement)) return;

  const box = viewport.getBoundingClientRect();
  const shown = {
    top: header.getBoundingClientRect().bottom,
    left: rowHeader.getBoundingClientRect().right,
    bottom: box.top + viewport.clientTop + viewport.clientHeight,
    right: box.left + viewport.clientLeft + viewport.clientWidth,
  };
  const rect = cell.getBoundingClientRect();
  const scrollBy = (start: number, end: number, from: number, to: number) => {
    if (start < from) return start - from;
    if (end > to) return Math.min(end - to, start - from);
    return 0;
  };
  const down = scrollBy(rect.top, rect.bottom, shown.top, shown.bottom);
  const right = scrollBy(rect.left, rect.right, shown.left, shown.right);
  if (Math.abs(down) >= 1) viewport.scrollTop += down;
  if (Math.abs(right) >= 1) viewport.scrollLeft += right;
}
