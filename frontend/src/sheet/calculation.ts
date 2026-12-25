import type { CalculatedCell } from '@gridly/shared/calc';
import type { CellContent } from '@gridly/shared/contracts';

export const CALCULATION_TIME_LIMIT_MS = 5000;

export interface CalculationRequest {
  rowCount: number;
  contents: CellContent[];
}

export type CalculationAnswer = { stopped: false; values: CalculatedCell[] } | { stopped: true };

export interface Calculation {
  calculate: (request: CalculationRequest) => Promise<CalculationAnswer>;
  dispose: () => void;
}

export interface CalculationWorker {
  calculate: (request: CalculationRequest) => Promise<CalculatedCell[]>;
  stop: () => void;
}

export function startCalculationWorker(): CalculationWorker {
  const worker = new Worker(new URL('./calculation.worker.ts', import.meta.url), {
    type: 'module',
  });
  const waitingAnswers: ((values: CalculatedCell[]) => void)[] = [];
  worker.addEventListener('message', (event: MessageEvent<CalculatedCell[]>) => {
    waitingAnswers.shift()?.(event.data);
  });

  return {
    calculate: (request) =>
      new Promise((resolve) => {
        waitingAnswers.push(resolve);
        worker.postMessage(request);
      }),
    stop: () => worker.terminate(),
  };
}

function stopAfter(ms: number) {
  let cancel = () => {};
  const stopped = new Promise<CalculationAnswer>((resolve) => {
    const timer = setTimeout(() => resolve({ stopped: true }), ms);
    cancel = () => clearTimeout(timer);
  });
  return { stopped, cancel };
}

export function createCalculation(
  startWorker: () => CalculationWorker = startCalculationWorker,
  timeLimitMs = CALCULATION_TIME_LIMIT_MS,
): Calculation {
  let worker: CalculationWorker | null = null;
  let abortRunning = () => {};

  function stopWorker(running: CalculationWorker) {
    running.stop();
    if (worker === running) worker = null;
  }

  return {
    async calculate(request) {
      worker ??= startWorker();
      const running = worker;
      const timeLimit = stopAfter(timeLimitMs);
      const aborted = new Promise<CalculationAnswer>((resolve) => {
        abortRunning = () => resolve({ stopped: true });
      });
      const answer = await Promise.race([
        running
          .calculate(request)
          .then((values): CalculationAnswer => ({ stopped: false, values })),
        timeLimit.stopped,
        aborted,
      ]);
      timeLimit.cancel();
      if (answer.stopped) stopWorker(running);
      return answer;
    },
    dispose() {
      abortRunning();
      if (worker) stopWorker(worker);
    },
  };
}
