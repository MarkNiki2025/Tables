import { z } from 'zod';
import { COLUMN_COUNT, INSERTED_ROWS_MAX, MAX_ROW_COUNT } from '../document/limits.js';

const versionSchema = z.int().nonnegative();

export const structureChangeSchema = z.discriminatedUnion('type', [
  linesSchema('INSERT_ROWS', MAX_ROW_COUNT, INSERTED_ROWS_MAX),
  linesSchema('DELETE_ROWS', MAX_ROW_COUNT, MAX_ROW_COUNT),
  linesSchema('INSERT_COLUMNS', COLUMN_COUNT, COLUMN_COUNT),
  linesSchema('DELETE_COLUMNS', COLUMN_COUNT, COLUMN_COUNT),
]);

export const structureRequestSchema = z.strictObject({
  operationId: z.uuid(),
  baseVersion: versionSchema,
  addressedAt: versionSchema,
  change: structureChangeSchema,
});

export const structureRefusalSchema = z.discriminatedUnion('code', [
  z.strictObject({ code: z.literal('LAST_LINE_NOT_EMPTY') }),
  z.strictObject({ code: z.literal('CHANGED_MEANWHILE'), changedBy: z.array(z.string()) }),
  z.strictObject({
    code: z.literal('FORMULA_TOO_LONG'),
    row: z.int().nonnegative().lt(MAX_ROW_COUNT),
    column: z.int().nonnegative().lt(COLUMN_COUNT),
  }),
]);

export const savedStructureChangeSchema = z.strictObject({
  version: z.int().positive(),
  change: structureChangeSchema,
});

export type StructureChange = z.infer<typeof structureChangeSchema>;
export type StructureRequest = z.infer<typeof structureRequestSchema>;
export type StructureRefusal = z.infer<typeof structureRefusalSchema>;
export type SavedStructureChange = z.infer<typeof savedStructureChangeSchema>;

function linesSchema<Type extends string>(type: Type, lineCount: number, countMax: number) {
  return z
    .strictObject({
      type: z.literal(type),
      at: z.int().nonnegative().lt(lineCount),
      count: z.int().positive().max(countMax),
    })
    .refine(({ at, count }) => at + count <= lineCount);
}
