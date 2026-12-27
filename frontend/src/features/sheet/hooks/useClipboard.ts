import type { ClipboardEvent } from 'react';
import type { Grid } from './useGrid';

function isTextField(target: EventTarget): boolean {
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
}

export function useClipboard(grid: Grid) {
  const handle = (event: ClipboardEvent, action: 'copy' | 'cut' | 'paste') => {
    if (isTextField(event.target)) return;
    event.preventDefault();
    if (action === 'paste') {
      grid.paste(event.clipboardData.getData('text/plain'));
      return;
    }
    const text = action === 'cut' ? grid.cut() : grid.copy();
    event.clipboardData.setData('text/plain', text);
  };
  return {
    onCopy: (event: ClipboardEvent) => handle(event, 'copy'),
    onCut: (event: ClipboardEvent) => handle(event, 'cut'),
    onPaste: (event: ClipboardEvent) => handle(event, 'paste'),
  };
}
