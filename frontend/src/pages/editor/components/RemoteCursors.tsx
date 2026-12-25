import { useSyncExternalStore } from 'react';
import type { Presence } from '@/sheet/presence';
import { PRESENCE_BACKGROUNDS, PRESENCE_BORDERS } from './presenceColor';

interface RemoteCursorsProps {
  presence: Presence;
  row: number;
  column: number;
}

export function RemoteCursors({ presence, row, column }: RemoteCursorsProps) {
  const here = useSyncExternalStore(presence.subscribe, () => presence.cursorsAt(row, column));
  const first = here[0];
  if (!first) return null;

  return (
    <span
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 z-10 border-2 ${PRESENCE_BORDERS[first.color]}`}
    >
      <span className="absolute -top-2 right-0 flex -translate-y-1/2 gap-0.5">
        {here.map((participant) => (
          <span
            key={participant.id}
            className={`max-w-28 truncate rounded-sm px-1 text-xs leading-4 text-on-presence ${PRESENCE_BACKGROUNDS[participant.color]}`}
          >
            {participant.name}
          </span>
        ))}
      </span>
    </span>
  );
}
