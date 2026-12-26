import { setImmediate } from 'node:timers/promises';
import { expect, it } from 'vitest';
import { rebuildInTurn } from '#api/operations/utils/rebuild-line.js';

const SMALL = 5_000;
const LARGE = 1_000_000;

it('rebuilds one large version at a time, small ones at once and none for a client that left', async () => {
  const started: string[] = [];
  let finishFirst = () => {};
  const rebuild = (name: string) => () => {
    started.push(name);
    return Promise.resolve();
  };
  const { signal } = new AbortController();
  const client = new AbortController();

  const first = rebuildInTurn(
    LARGE,
    () => {
      started.push('first large');
      return new Promise<void>((resolve) => (finishFirst = resolve));
    },
    signal,
  );
  const left = rebuildInTurn(LARGE, rebuild('client left'), client.signal);
  const second = rebuildInTurn(LARGE, rebuild('second large'), signal);
  await rebuildInTurn(SMALL, rebuild('small'), signal);
  await setImmediate();
  expect(started.toSorted()).toEqual(['first large', 'small']);

  client.abort(new Error('left'));
  finishFirst();
  await expect(left).rejects.toThrow('left');
  await Promise.all([first, second]);
  expect(started.at(-1)).toBe('second large');
  expect(started).not.toContain('client left');
});
