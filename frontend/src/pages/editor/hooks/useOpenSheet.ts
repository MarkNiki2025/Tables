import { useEffect, useEffectEvent, useMemo } from 'react';
import { fetchSheet, sendOperation } from '@entities/sheet/api';
import { createCalculation } from '@/sheet/calculation';
import { createOpenSheet, type Conflict, type OpenSheet } from '@/sheet/openSheet';

const RETRY_DELAY_MS = 2000;

export function useOpenSheet(sheetId: string, onConflict: (conflict: Conflict) => void): OpenSheet {
  const reportConflict = useEffectEvent(onConflict);

  const sheet = useMemo(
    () =>
      createOpenSheet({
        load: () => fetchSheet(sheetId),
        send: (operation) => sendOperation(sheetId, operation),
        onConflict: (conflict) => reportConflict(conflict),
        calculation: createCalculation(),
        retryDelayMs: RETRY_DELAY_MS,
      }),
    [sheetId],
  );

  useEffect(() => {
    void sheet.start();
    return () => sheet.dispose();
  }, [sheet]);

  return sheet;
}
