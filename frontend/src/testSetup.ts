import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { createBatchCalculator } from '@/sheet/batchCalculator';
import type { CalculationRequest } from '@/sheet/calculation';

class InProcessWorker extends EventTarget {
  private readonly calculate = createBatchCalculator();
  private terminated = false;

  postMessage(request: CalculationRequest) {
    const values = this.calculate(request);
    setTimeout(() => {
      if (!this.terminated) this.dispatchEvent(new MessageEvent('message', { data: values }));
    });
  }

  terminate() {
    this.terminated = true;
  }
}

function createLocks() {
  let queue: Promise<unknown> = Promise.resolve();

  return {
    request<T>(_name: string, callback: () => Promise<T>): Promise<T> {
      const result = queue.then(callback);
      queue = result.catch(() => undefined);
      return result;
    },
  };
}

HTMLDialogElement.prototype.showModal = function () {
  this.open = true;
};
HTMLDialogElement.prototype.close = function () {
  this.open = false;
};

beforeEach(() => {
  vi.stubGlobal('Worker', InProcessWorker);
  vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), { matches: false }));
  Object.defineProperty(navigator, 'locks', { value: createLocks(), configurable: true });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});
