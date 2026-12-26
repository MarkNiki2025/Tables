import { z } from 'zod';
import {
  CHANGED_CELLS_MAX,
  COLUMN_COUNT,
  INSERTED_ROWS_MAX,
  MAX_ROW_COUNT,
} from '../document/limits.js';
import { cellContentSchema } from './cell.js';
import { columnWidthsSchema, formattedCellSchema } from './format.js';

const versionSchema = z.int().nonnegative();

const undoneSchema = z.object({ undoes: z.int().positive().optional() });
const returnedSchema = undoneSchema.extend({
  cells: z.array(cellContentSchema).max(CHANGED_CELLS_MAX).optional(),
  formats: z.array(formattedCellSchema).max(CHANGED_CELLS_MAX).optional(),
  columnWidths: columnWidthsSchema.optional(),
});

const anyRowsInsertedSchema = linesSchema('INSERT_ROWS', MAX_ROW_COUNT, MAX_ROW_COUNT);
const rowsDeletedSchema = linesSchema('DELETE_ROWS', MAX_ROW_COUNT, MAX_ROW_COUNT);
const columnsInsertedSchema = linesSchema('INSERT_COLUMNS', COLUMN_COUNT, COLUMN_COUNT);
const columnsDeletedSchema = linesSchema('DELETE_COLUMNS', COLUMN_COUNT, COLUMN_COUNT);

export const structureChangeSchema = z.discriminatedUnion('type', [
  linesSchema('INSERT_ROWS', MAX_ROW_COUNT, INSERTED_ROWS_MAX),
  rowsDeletedSchema,
  columnsInsertedSchema,
  columnsDeletedSchema,
]);

export const movedLinesSchema = z.discriminatedUnion('type', [
  anyRowsInsertedSchema,
  rowsDeletedSchema,
  columnsInsertedSchema,
  columnsDeletedSchema,
]);

export const loggedStructureChangeSchema = z.discriminatedUnion('type', [
  anyRowsInsertedSchema.safeExtend(returnedSchema.shape),
  rowsDeletedSchema.safeExtend(undoneSchema.shape),
  columnsInsertedSchema.safeExtend(returnedSchema.shape),
  columnsDeletedSchema.safeExtend(undoneSchema.shape),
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
  z.strictObject({ code: z.literal('UNDO_TOO_LARGE') }),
  z.strictObject({
    code: z.literal('FORMULA_TOO_LONG'),
    row: z.int().nonnegative().lt(MAX_ROW_COUNT),
    column: z.int().nonnegative().lt(COLUMN_COUNT),
  }),
]);

export const linesRestoredSchema = z.strictObject({ type: z.literal('RESTORE') });

export const savedStructureChangeSchema = z.strictObject({
  version: z.int().positive(),
  change: z.union([movedLinesSchema, linesRestoredSchema]),
});

export type StructureChange = z.infer<typeof structureChangeSchema>;
export type LoggedStructureChange = z.infer<typeof loggedStructureChangeSchema>;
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
