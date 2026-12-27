import type { CalculatedCell, CellValue } from '@gridly/shared/calc';
import type { StructureChange } from '@gridly/shared/contracts';
import { positionAfter } from '@gridly/shared/document';
import { addressOf, keyOf } from '@entities/sheet/cell/address';
import type { Calculation, CalculationRequest } from './calculation';

export interface CellValuesSource {
  contentAt: (key: string) => string;
  allKeys: () => Iterable<string>;
  onValues: () => void;
  onStopped: () => void;
}

export interface CellValues {
  readonly stopped: boolean;
  valueAt: (key: string) => CellValue | undefined;
  markChanged: (keys: Iterable<string>) => void;
  shift: (change: StructureChange) => void;
  resume: () => void;
  dispose: () => void;
}

export function createCellValues(calculation: Calculation, source: CellValuesSource): CellValues {
  let values = new Map<string, CellValue>();
  let changedKeys = new Set<string>();
  let calculating = false;
  let calculateAgain = false;
  let stopped = false;
  let generation = 0;
  let resumedSinceStart = false;
  let recalculateAll = false;

  function takeRequest(): CalculationRequest {
    if (recalculateAll) changedKeys = new Set([...changedKeys, ...source.allKeys()]);
    const contents = [...changedKeys].map((key) => ({
      ...addressOf(key),
      content: source.contentAt(key),
    }));
    changedKeys = new Set();
    return { contents };
  }

  function remember(
    { contents }: CalculationRequest,
    changed: CalculatedCell[],
    isWholeSheet: boolean,
  ) {
    for (const { row, column, content } of contents) {
      const key = keyOf(row, column);
      if (content === '') values.delete(key);
      else if (isWholeSheet || !values.has(key)) values.set(key, null);
    }
    for (const { row, column, value } of changed) {
      const key = keyOf(row, column);
      if (values.has(key)) values.set(key, value);
    }
  }

  function forgetAll() {
    values = new Map();
    changedKeys = new Set(source.allKeys());
  }

  async function calculateOnce() {
    if (stopped || changedKeys.size === 0) return;
    const isWholeSheet = recalculateAll;
    const request = takeRequest();
    recalculateAll = false;
    const started = generation;
    resumedSinceStart = false;
    const answer = await calculation.calculate(request);
    if (generation !== started) return;
    if (!answer.stopped) {
      remember(request, answer.values, isWholeSheet);
      source.onValues();
      return;
    }
    forgetAll();
    if (resumedSinceStart) {
      calculateAgain = true;
      return;
    }
    stopped = true;
    source.onStopped();
  }

  async function calculateChanges() {
    if (calculating) {
      calculateAgain = true;
      return;
    }
    calculating = true;
    try {
      do {
        calculateAgain = false;
        await calculateOnce();
      } while (calculateAgain);
    } finally {
      calculating = false;
    }
  }

  return {
    get stopped() {
      return stopped;
    },
    valueAt: (key) => values.get(key),
    markChanged(keys) {
      for (const key of keys) changedKeys.add(key);
      void calculateChanges();
    },
    shift(change) {
      generation++;
      calculation.dispose();
      const shifted = new Map<string, CellValue>();
      for (const [key, value] of values) {
        const moved = positionAfter(change, addressOf(key));
        if (moved) shifted.set(keyOf(moved.row, moved.column), value);
      }
      values = shifted;
      recalculateAll = true;
    },
    resume() {
      resumedSinceStart = true;
      stopped = false;
    },
    dispose() {
      generation++;
      calculation.dispose();
      values = new Map();
      changedKeys = new Set();
    },
  };
}
