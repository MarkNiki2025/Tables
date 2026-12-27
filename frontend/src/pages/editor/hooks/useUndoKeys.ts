import { useEffect, useEffectEvent } from 'react';
import type { Direction } from '@entities/sheet/store/undoHistory';

function directionOf({ code, shiftKey }: KeyboardEvent): Direction | null {
  if (code === 'KeyZ') return shiftKey ? 'redo' : 'undo';
  return code === 'KeyY' && !shiftKey ? 'redo' : null;
}

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.closest('input, textarea') !== null;
}

export function useUndoKeys(enabled: boolean, onStep: (direction: Direction) => void) {
  const step = useEffectEvent((event: KeyboardEvent) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || isTyping(event.target)) return;
    const direction = directionOf(event);
    if (!direction || document.querySelector('dialog[open]')) return;
    event.preventDefault();
    if (enabled) onStep(direction);
  });

  useEffect(() => {
    const listener = (event: KeyboardEvent) => step(event);
    document.addEventListener('keydown', listener);
    return () => document.removeEventListener('keydown', listener);
  }, []);
}
