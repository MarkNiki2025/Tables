import type { CalculatedCell } from '@gridly/shared/calc';
import { afterEach, expect, it, vi } from 'vitest';
import { createCalculation, type CalculationWorker } from '@entities/sheet/calc/calculation';

const request = { contents: [{ row: 0, column: 0, content: '=1+1' }] };

afterEach(() => {
  vi.useRealTimers();
});

it('stops a worker that does not answer in time and starts a new one for the next batch', async () => {
  vi.useFakeTimers();
  const stopped: string[] = [];
  const answered: CalculatedCell[] = [{ row: 0, column: 0, value: 2 }];
  const workers: CalculationWorker[] = [
    { calculate: () => new Promise(() => {}), stop: () => stopped.push('first') },
    { calculate: () => Promise.resolve(answered), stop: () => stopped.push('second') },
  ];
  const calculation = createCalculation(() => workers.shift()!, 5000);

  const first = calculation.calculate(request);
  await vi.advanceTimersByTimeAsync(5000);

  await expect(first).resolves.toEqual({ stopped: true });
  expect(stopped).toEqual(['first']);
  await expect(calculation.calculate(request)).resolves.toEqual({
    stopped: false,
    values: answered,
  });
});
