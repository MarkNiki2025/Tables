import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@components/Button';
import { useVersions } from '@entities/sheet/hooks/useVersions';
import { errorCodeOf } from '@entities/http';
import type { VersionEntry } from '@gridly/shared/contracts';
import type { OpenSheet } from '@entities/sheet/store/openSheet';
import { useLiveVersions } from '@features/history/hooks/useLiveVersions';
import { summaryLabel, timeLabel } from '@features/history/services/versionLabels';

interface HistoryPanelProps {
  sheetId: string;
  sheet: OpenSheet;
  shown: number | null;
  onSelect: (entry: VersionEntry) => void;
  onClose: () => void;
}

export function HistoryPanel({ sheetId, sheet, shown, onSelect, onClose }: HistoryPanelProps) {
  const { t, i18n } = useTranslation();
  const versions = useVersions(sheetId);
  useLiveVersions(sheetId, sheet);
  const entries = versions.data?.pages.flatMap((page) => page.versions);

  return (
    <aside
      aria-label={t('history.open')}
      className="flex max-h-[calc(100dvh-12rem)] w-full flex-col gap-2 rounded-lg border border-line bg-surface p-3 md:w-72 md:shrink-0"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-bold">{t('history.open')}</h2>
        <Button aria-label={t('history.close')} onClick={onClose}>
          <X aria-hidden="true" className="size-5" />
        </Button>
      </div>
      {versions.isPending && <p role="status">{t('common.loading')}</p>}
      {versions.error && <p role="alert">{t(`errors.${errorCodeOf(versions.error)}`)}</p>}
      {entries?.length === 0 && <p className="text-quiet">{t('history.empty')}</p>}
      <ul className="flex min-h-0 flex-col gap-1 overflow-auto">
        {entries?.map((entry) => (
          <li key={entry.version}>
            <button
              type="button"
              aria-current={entry.version === shown || undefined}
              onClick={() => onSelect(entry)}
              className="w-full rounded-lg border border-transparent px-2 py-1.5 text-left text-sm hover:border-accent aria-current:border-accent aria-current:bg-accent/15"
            >
              <span className="block font-semibold wrap-anywhere">
                v{entry.version} {entry.author}
              </span>
              <span className="block text-quiet">{timeLabel(entry.createdAt, i18n.language)}</span>
              <span className="block">{summaryLabel(entry, t)}</span>
            </button>
          </li>
        ))}
      </ul>
      {versions.hasNextPage && (
        <Button loading={versions.isFetchingNextPage} onClick={() => void versions.fetchNextPage()}>
          {t('history.more')}
        </Button>
      )}
    </aside>
  );
}
