import { useEffect, useEffectEvent, useMemo } from 'react';
import { currentAccessToken, refreshSession } from '@entities/http';
import { fetchMissedOperations, fetchSheet, sendOperation } from '@entities/sheet/api';
import { createCalculation } from '@entities/sheet/calc/calculation';
import { createLiveConnection } from '@entities/sheet/connection/liveConnection';
import type { EditedCell } from '@entities/sheet/store/editQueue';
import {
  createOpenSheet,
  type Conflict,
  type FormatsRefused,
  type OpenSheet,
  type StructureRefused,
  type UndoOutcome,
} from '@entities/sheet/store/openSheet';

const RETRY_DELAY_MS = 2000;

export function useOpenSheet(
  sheetId: string,
  onConflict: (conflict: Conflict) => void,
  onStructureRefused: (refused: StructureRefused) => void,
  onUndoIncomplete: (outcome: UndoOutcome) => void,
  onEditsForbidden: (cells: EditedCell[]) => void,
  onFormatsRefused: (refused: FormatsRefused) => void,
): OpenSheet {
  const reportConflict = useEffectEvent(onConflict);
  const reportStructureRefused = useEffectEvent(onStructureRefused);

  const reportUndoIncomplete = useEffectEvent(onUndoIncomplete);
  const reportEditsForbidden = useEffectEvent(onEditsForbidden);
  const reportFormatsRefused = useEffectEvent(onFormatsRefused);

  const sheet = useMemo(
    () =>
      createOpenSheet({
        load: () => fetchSheet(sheetId),
        send: (operation) => sendOperation(sheetId, operation),
        fetchMissed: (after) => fetchMissedOperations(sheetId, after),
        live: createLiveConnection({
          sheetId,
          accessToken: currentAccessToken,
          refreshToken: refreshSession,
          retryDelayMs: RETRY_DELAY_MS,
        }),
        onConflict: (conflict) => reportConflict(conflict),
        onStructureRefused: (refused) => reportStructureRefused(refused),
        onUndoIncomplete: (outcome) => reportUndoIncomplete(outcome),
        onEditsForbidden: (cells) => reportEditsForbidden(cells),
        onFormatsRefused: (refused) => reportFormatsRefused(refused),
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
