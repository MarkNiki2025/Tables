import { z } from 'zod';

export const fieldErrorCodeSchema = z.enum([
  'REQUIRED',
  'TOO_SHORT',
  'TOO_LONG',
  'INVALID_EMAIL',
  'INVALID_VALUE',
]);

export const fieldErrorSchema = z.strictObject({
  path: z.string(),
  code: fieldErrorCodeSchema,
});

export const errorResponseSchema = z.discriminatedUnion('code', [
  z.strictObject({
    code: z.literal('VALIDATION_FAILED'),
    params: z.strictObject({ fields: z.array(fieldErrorSchema) }),
  }),
  z.strictObject({
    code: z.literal('FORMULA_SYNTAX'),
    params: z.strictObject({ position: z.int().nonnegative() }),
  }),
  z.strictObject({
    code: z.enum(['CSV_TOO_MANY_COLUMNS', 'CSV_CELL_TOO_LONG', 'CSV_BROKEN_QUOTES']),
    params: z.strictObject({ line: z.int().positive() }),
  }),
  z.strictObject({
    code: z.enum([
      'INVALID_CREDENTIALS',
      'UNAUTHENTICATED',
      'REFRESH_INVALID',
      'FORBIDDEN',
      'NOT_FOUND',
      'EMAIL_TAKEN',
      'FORMULA_TOO_LONG',
      'FORMULA_TOO_DEEP',
      'SHEET_OUTDATED',
      'SHEET_FULL',
      'VERSION_TOO_FAR',
      'INVITATION_INVALID',
      'INVITATION_OTHER_EMAIL',
      'ALREADY_MEMBER',
      'LINK_INVALID',
      'CSV_NOT_TEXT',
      'CSV_TOO_LARGE',
      'CSV_TOO_MANY_ROWS',
      'CSV_TOO_MANY_CELLS',
      'EXPORT_TOO_SLOW',
      'RATE_LIMITED',
      'INTERNAL_ERROR',
    ]),
  }),
]);

export type FieldErrorCode = z.infer<typeof fieldErrorCodeSchema>;
export type FieldError = z.infer<typeof fieldErrorSchema>;
export type ErrorResponse = z.infer<typeof errorResponseSchema>;
export type ErrorCode = ErrorResponse['code'];

export function toFieldErrors(error: z.ZodError): FieldError[] {
  return error.issues.map((issue) => ({
    path: issue.path.map(String).join('.'),
    code: toFieldErrorCode(issue),
  }));
}

function toFieldErrorCode(issue: z.core.$ZodIssue): FieldErrorCode {
  switch (issue.code) {
    case 'invalid_type':
      return 'REQUIRED';
    case 'too_small':
      return issue.minimum === 1 ? 'REQUIRED' : 'TOO_SHORT';
    case 'too_big':
      return 'TOO_LONG';
    case 'invalid_format':
      return issue.format === 'email' ? 'INVALID_EMAIL' : 'INVALID_VALUE';
    default:
      return 'INVALID_VALUE';
  }
}
