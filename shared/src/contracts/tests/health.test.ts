import { describe, expect, it } from 'vitest';
import { healthResponseSchema } from '../health.js';

describe('healthResponseSchema', () => {
  it.each(['up', 'down'])('accepts a running server with the database %s', (database) => {
    const response = { server: 'up', database };

    expect(healthResponseSchema.parse(response)).toEqual(response);
  });

  it.each([
    ['an unknown database state', { server: 'up', database: 'slow' }],
    ['a missing database state', { server: 'up' }],
    ['a field outside the contract', { server: 'up', database: 'down', error: 'ECONNREFUSED' }],
  ])('rejects %s', (_case, response) => {
    expect(healthResponseSchema.safeParse(response).success).toBe(false);
  });
});
