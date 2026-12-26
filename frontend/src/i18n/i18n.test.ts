import { fieldErrorCodeSchema } from '@gridly/shared/contracts';
import { describe, expect, it } from 'vitest';
import { ERROR_STATUS } from '@/tests/testServer';
import { en } from './en';
import { uk } from './uk';

function keysOf(texts: object, prefix = ''): string[] {
  return Object.entries(texts).flatMap(([key, value]: [string, unknown]) =>
    typeof value === 'object' && value !== null
      ? keysOf(value, `${prefix}${key}.`)
      : [`${prefix}${key}`],
  );
}

describe.each([
  ['uk', uk],
  ['en', en],
])('%s texts', (_locale, texts) => {
  it('have the same keys as the other language', () => {
    expect(keysOf(texts).sort()).toEqual(keysOf(texts === uk ? en : uk).sort());
  });

  it('cover every error code', () => {
    expect(Object.keys(texts.errors)).toEqual(expect.arrayContaining(Object.keys(ERROR_STATUS)));
    expect(Object.keys(texts.fieldErrors)).toEqual(
      expect.arrayContaining(fieldErrorCodeSchema.options),
    );
  });

  it('are never empty', () => {
    expect(JSON.stringify(texts)).not.toContain('""');
  });
});
