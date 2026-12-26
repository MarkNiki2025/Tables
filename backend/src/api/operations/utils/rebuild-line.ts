import { KeyedQueue } from './keyed-queue.js';

const LARGE_REBUILD_MIN = 100_000;
const LARGE_REBUILDS = 'large rebuilds';

const line = new KeyedQueue();

export function rebuildInTurn<Result>(
  size: number,
  rebuild: () => Promise<Result>,
  signal: AbortSignal,
): Promise<Result> {
  if (size < LARGE_REBUILD_MIN) return rebuild();
  return line.run(LARGE_REBUILDS, async () => {
    signal.throwIfAborted();
    return rebuild();
  });
}
