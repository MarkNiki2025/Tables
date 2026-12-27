import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { versionOptions } from '@entities/sheet/hooks/useVersions';
import { createCalculation } from '@entities/sheet/calc/calculation';
import type { LiveConnection } from '@entities/sheet/connection/liveConnection';
import { createOpenSheet, type OpenSheet } from '@entities/sheet/store/openSheet';

const NO_LIVE_CONNECTION: LiveConnection = {
  open: () => {},
  select: () => {},
  close: () => {},
};

function readOnly(): Promise<never> {
  return Promise.reject(new Error('A version preview is read only'));
}

export function useVersionSheet(sheetId: string, version: number): OpenSheet {
  const queryClient = useQueryClient();

  const sheet = useMemo(
    () =>
      createOpenSheet({
        load: async () => {
          const content = await queryClient.ensureQueryData(versionOptions(sheetId, version));
          return { ...content.sheet, role: 'VIEWER' };
        },
        send: readOnly,
        fetchMissed: readOnly,
        live: NO_LIVE_CONNECTION,
        onConflict: () => {},
        onStructureRefused: () => {},
        calculation: createCalculation(),
        retryDelayMs: 0,
      }),
    [queryClient, sheetId, version],
  );

  useEffect(() => {
    void sheet.start();
    return () => sheet.dispose();
  }, [sheet]);

  return sheet;
}
