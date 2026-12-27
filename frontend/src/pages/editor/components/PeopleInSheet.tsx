import { useSyncExternalStore } from 'react';
import type { Selection } from '@gridly/shared/contracts';
import { useTranslation } from 'react-i18next';
import { cellAddress } from '@entities/sheet/cell/address';
import type { Presence } from '@entities/sheet/connection/presence';
import { PRESENCE_BACKGROUNDS } from '@features/sheet/utils/presenceColor';

function rangeAddress({ from, to }: Selection): string {
  const start = cellAddress(from.row, from.column);
  if (from.row === to.row && from.column === to.column) return start;
  return `${start}:${cellAddress(to.row, to.column)}`;
}

export function PeopleInSheet({ presence }: { presence: Presence }) {
  const { t } = useTranslation();
  const others = useSyncExternalStore(presence.subscribe, presence.getOthers);
  if (others.length === 0) return null;

  return (
    <section
      aria-label={t('editor.peopleHere')}
      className="flex flex-wrap items-center gap-2 text-sm"
    >
      <h2 className="text-quiet">{t('editor.peopleHere')}</h2>
      <ul className="flex flex-wrap gap-2">
        {others.map(({ id, name, color, selection }) => (
          <li
            key={id}
            className="flex items-center gap-1.5 rounded-full border border-line px-2.5 py-0.5"
          >
            <span
              aria-hidden="true"
              className={`size-2.5 rounded-full ${PRESENCE_BACKGROUNDS[color]}`}
            />
            <span>{name}</span>
            {selection && (
              <span className="text-quiet">
                {t('editor.personAt', { address: rangeAddress(selection) })}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
