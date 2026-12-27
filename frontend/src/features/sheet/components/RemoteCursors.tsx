import { useSyncExternalStore } from 'react';
import type { Presence } from '@entities/sheet/connection/presence';
import {
  PRESENCE_BACKGROUNDS,
  PRESENCE_BORDERS,
  PRESENCE_FILLS,
} from '@features/sheet/utils/presenceColor';

interface RemoteCursorsProps {
  presence: Presence;
  row: number;
  column: number;
}

function edgeClasses(edges: string): string[] {
  return [
    edges.includes('t') ? 'border-t-2' : '',
    edges.includes('r') ? 'border-r-2' : '',
    edges.includes('b') ? 'border-b-2' : '',
    edges.includes('l') ? 'border-l-2' : '',
  ];
}

export function RemoteCursors({ presence, row, column }: RemoteCursorsProps) {
  const here = useSyncExternalStore(presence.subscribe, () => presence.cursorsAt(row, column));
  if (here.length === 0) return null;
  const labelled = here.filter((cursor) => cursor.labelled);
  const nameInside = row === 0;

  return (
    <>
      {here.map(({ participant, edges }) => (
        <span
          key={participant.id}
          aria-hidden="true"
          data-remote-selection
          className={[
            'pointer-events-none absolute inset-0',
            PRESENCE_FILLS[participant.color],
            PRESENCE_BORDERS[participant.color],
            ...edgeClasses(edges),
          ].join(' ')}
        />
      ))}
      {labelled.length > 0 && (
        <span
          aria-hidden="true"
          data-remote-name={nameInside ? 'inside' : 'above'}
          className={
            nameInside
              ? 'pointer-events-none absolute top-0.5 right-0.5 z-5 flex gap-0.5'
              : 'pointer-events-none absolute -top-2 right-0 z-5 flex -translate-y-1/2 gap-0.5'
          }
        >
          {labelled.map(({ participant }) => (
            <span
              key={participant.id}
              className={`max-w-28 truncate rounded-sm px-1 text-xs leading-4 text-on-presence ${PRESENCE_BACKGROUNDS[participant.color]}`}
            >
              {participant.name}
            </span>
          ))}
        </span>
      )}
    </>
  );
}
