import { useEffect } from 'react';
import { useRefreshVersions } from '@entities/sheet/hooks/useVersions';
import type { OpenSheet } from '@entities/sheet/store/openSheet';

const REFRESH_INTERVAL_MS = 1000;

export function useLiveVersions(sheetId: string, sheet: OpenSheet) {
  const refresh = useRefreshVersions(sheetId);

  useEffect(() => {
    let seen = sheet.getVersion();
    let refreshedAt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = sheet.subscribe(() => {
      if (sheet.getVersion() === seen) return;
      seen = sheet.getVersion();
      if (timer !== undefined) return;
      const wait = Math.max(0, refreshedAt + REFRESH_INTERVAL_MS - Date.now());
      timer = setTimeout(() => {
        timer = undefined;
        refreshedAt = Date.now();
        refresh();
      }, wait);
    });
    return () => {
      unsubscribe();
      clearTimeout(timer);
    };
  }, [sheet, refresh]);
}
