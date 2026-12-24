import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { errorResponseSchema, toFieldErrors } from '../errors.js';

describe('errorResponseSchema', () => {
  it('accepts a code without parameters', () => {
    const response = { code: 'EMAIL_TAKEN' };

    expect(errorResponseSchema.parse(response)).toEqual(response);
  });

  it('accepts a validation error with its fields', () => {
    const response = {
      code: 'VALIDATION_FAILED',
      params: { fields: [{ path: 'email', code: 'INVALID_EMAIL' }] },
    };

    expect(errorResponseSchema.parse(response)).toEqual(response);
  });

  it.each([
    ['an unknown code', { code: 'SOMETHING_ELSE' }],
    ['a validation error without fields', { code: 'VALIDATION_FAILED' }],
    ['a field outside the contract', { code: 'INTERNAL_ERROR', stack: 'at line 1' }],
  ])('rejects %s', (_case, response) => {
    expect(errorResponseSchema.safeParse(response).success).toBe(false);
  });
});

describe('toFieldErrors', () => {
  const schema = z.strictObject({
    email: z.email(),
    title: z.string().min(1).max(5),
    secret: z.string().min(8),
    kind: z.enum(['a', 'b']),
  });

  function fieldErrors(input: unknown) {
    const result = schema.safeParse(input);
    if (result.success) throw new Error('Expected the input to be invalid');
    return toFieldErrors(result.error);
  }

  it('gives every invalid field its own code', () => {
    expect(fieldErrors({ email: 'x', title: 'too long', secret: 'short', kind: 'c' })).toEqual([
      { path: 'email', code: 'INVALID_EMAIL' },
      { path: 'title', code: 'TOO_LONG' },
      { path: 'secret', code: 'TOO_SHORT' },
      { path: 'kind', code: 'INVALID_VALUE' },
    ]);
  });

  it('reports missing fields and empty required text as required', () => {
    expect(fieldErrors({ title: '', kind: 'a' })).toEqual([
      { path: 'email', code: 'REQUIRED' },
      { path: 'title', code: 'REQUIRED' },
      { path: 'secret', code: 'REQUIRED' },
    ]);
  });
});
