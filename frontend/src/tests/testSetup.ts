import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { createBatchCalculator } from '@entities/sheet/calc/batchCalculator';
import type { CalculationRequest } from '@entities/sheet/calc/calculation';

vi.mock('@entities/sheet/connection/liveConnection', async () => {
  const { createFakeLive, rememberFakeLive } = await import('@/tests/testLive');
  return { createLiveConnection: () => rememberFakeLive(createFakeLive()) };
});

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

const GRID_VIEWPORT_HEIGHT = 720;
const GRID_ROW_HEIGHT = 36;

Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
  configurable: true,
  get(this: HTMLElement) {
    return this.hasAttribute('data-grid-viewport') ? GRID_VIEWPORT_HEIGHT : 0;
  },
});
Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
  configurable: true,
  get(this: HTMLElement) {
    return this instanceof HTMLTableRowElement ? GRID_ROW_HEIGHT : 0;
  },
});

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
