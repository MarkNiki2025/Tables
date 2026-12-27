import type { Participant } from '@gridly/shared/contracts';
import { keyOf } from '@entities/sheet/cell/address';

export interface RemoteCursor {
  participant: Participant;
  edges: string;
  labelled: boolean;
}

export interface Presence {
  subscribe: (listener: () => void) => () => void;
  getOthers: () => readonly Participant[];
  cursorsAt: (row: number, column: number) => readonly RemoteCursor[];
  update: (participants: Participant[]) => void;
  setOwnId: (id: string) => void;
  clear: () => void;
}

const NOBODY: readonly Participant[] = [];
const NO_CURSORS: readonly RemoteCursor[] = [];
const REMEMBERED_CELLS_MAX = 5_000;

function cursorAt(participant: Participant, row: number, column: number): RemoteCursor | null {
  const range = participant.selection;
  if (!range) return null;
  const { from, to } = range;
  if (row < from.row || row > to.row || column < from.column || column > to.column) return null;
  return {
    participant,
    edges: [
      row === from.row ? 't' : '',
      column === to.column ? 'r' : '',
      row === to.row ? 'b' : '',
      column === from.column ? 'l' : '',
    ].join(''),
    labelled: row === from.row && column === from.column,
  };
}

function sameCursors(left: readonly RemoteCursor[], right: readonly RemoteCursor[]): boolean {
  return (
    left.length === right.length &&
    left.every((cursor, index) => {
      const other = right[index];
      return (
        other !== undefined &&
        cursor.edges === other.edges &&
        cursor.labelled === other.labelled &&
        cursor.participant.id === other.participant.id &&
        cursor.participant.name === other.participant.name &&
        cursor.participant.color === other.participant.color
      );
    })
  );
}

export function createPresence(): Presence {
  const listeners = new Set<() => void>();
  let ownId: string | null = null;
  let everyone: Participant[] = [];
  let others: readonly Participant[] = NOBODY;
  let selecting: readonly Participant[] = NOBODY;
  const shown = new Map<string, readonly RemoteCursor[]>();

  function rebuild() {
    others = ownId === null ? NOBODY : everyone.filter(({ id }) => id !== ownId);
    selecting = others.filter(({ selection }) => selection !== null);
    if (shown.size > REMEMBERED_CELLS_MAX) shown.clear();
    for (const listener of listeners) listener();
  }

  function cursorsAt(row: number, column: number): readonly RemoteCursor[] {
    const key = keyOf(row, column);
    const here: RemoteCursor[] = [];
    for (const participant of selecting) {
      const cursor = cursorAt(participant, row, column);
      if (cursor) here.push(cursor);
    }
    if (here.length === 0) {
      shown.delete(key);
      return NO_CURSORS;
    }
    const before = shown.get(key);
    if (before && sameCursors(before, here)) return before;
    shown.set(key, here);
    return here;
  }

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getOthers: () => others,
    cursorsAt,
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
