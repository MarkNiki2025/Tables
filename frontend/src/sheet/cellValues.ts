import type { CalculatedCell, CellValue } from '@gridly/shared/calc';
import { addressOf, keyOf } from './cellKey';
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

  function takeRequest(): CalculationRequest {
    const contents = [...changedKeys].map((key) => ({
      ...addressOf(key),
      content: source.contentAt(key),
    }));
    changedKeys = new Set();
    return { contents };
  }

  function remember({ contents }: CalculationRequest, changed: CalculatedCell[]) {
    for (const { row, column, content } of contents) {
      const key = keyOf(row, column);
      if (content === '') values.delete(key);
      else if (!values.has(key)) values.set(key, null);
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
    const request = takeRequest();
    const started = generation;
    resumedSinceStart = false;
    const answer = await calculation.calculate(request);
    if (generation !== started) return;
    if (!answer.stopped) {
      remember(request, answer.values);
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
