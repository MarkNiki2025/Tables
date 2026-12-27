import { useEffect, useMemo } from 'react';
import { fetchSharedMissedOperations, fetchSharedSheet } from '@entities/sheet/api';
import { createCalculation } from '@entities/sheet/calc/calculation';
import { createLiveConnection } from '@entities/sheet/connection/liveConnection';
import { createOpenSheet, type OpenSheet } from '@entities/sheet/store/openSheet';

const RETRY_DELAY_MS = 2000;

export function useSharedSheet(token: string): OpenSheet {
  const sheet = useMemo(() => {
    let sheetId = '';
    return createOpenSheet({
      load: async () => {
        const content = await fetchSharedSheet(token);
        sheetId = content.id;
        return content;
      },
      send: () => Promise.reject(new Error('A guest cannot change a sheet')),
      fetchMissed: (after) => fetchSharedMissedOperations(token, after),
      live: createLiveConnection({
        sheetId: () => sheetId,
        shareToken: token,
        accessToken: () => null,
        refreshToken: () => Promise.resolve(),
        retryDelayMs: RETRY_DELAY_MS,
      }),
      onConflict: () => {},
      onStructureRefused: () => {},
      calculation: createCalculation(),
      retryDelayMs: RETRY_DELAY_MS,
    });
  }, [token]);

  useEffect(() => {
    void sheet.start();
    return () => sheet.dispose();
  }, [sheet]);

  return sheet;
}
