import type { Participant } from '@gridly/shared/contracts';
import { keyOf } from './cellKey';

export interface Presence {
  subscribe: (listener: () => void) => () => void;
  getOthers: () => readonly Participant[];
  cursorsAt: (row: number, column: number) => readonly Participant[];
  update: (participants: Participant[]) => void;
  setOwnId: (id: string) => void;
  clear: () => void;
}

const NOBODY: readonly Participant[] = [];

export function createPresence(): Presence {
  const listeners = new Set<() => void>();
  let ownId: string | null = null;
  let everyone: Participant[] = [];
  let others: readonly Participant[] = NOBODY;
  let cursors = new Map<string, Participant[]>();

  function rebuild() {
    others = ownId === null ? NOBODY : everyone.filter(({ id }) => id !== ownId);
    cursors = new Map();
    for (const participant of others) {
      if (!participant.selection) continue;
      const { row, column } = participant.selection.from;
      const key = keyOf(row, column);
      cursors.set(key, [...(cursors.get(key) ?? []), participant]);
    }
    for (const listener of listeners) listener();
  }

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getOthers: () => others,
    cursorsAt: (row, column) => cursors.get(keyOf(row, column)) ?? NOBODY,
    update(participants) {
      everyone = participants;
      rebuild();
    },
    setOwnId(id) {
      ownId = id;
      rebuild();
    },
    clear() {
      ownId = null;
      everyone = [];
      rebuild();
    },
  };
}
