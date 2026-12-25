import { z } from 'zod';
import {
  CHANGED_CELLS_MAX,
  COLUMN_COUNT,
  CONTENT_MAX_LENGTH,
  MAX_ROW_COUNT,
  MISSED_OPERATIONS_MAX,
} from '../document/limits.js';
import { sheetRoleSchema } from './sheet.js';
import {
  savedStructureChangeSchema,
  structureChangeSchema,
  structureRefusalSchema,
  structureRequestSchema,
} from './structure.js';

const versionSchema = z.int().nonnegative();

const contentSchema = z.string().max(CONTENT_MAX_LENGTH).refine(isStorable);

export const cellPositionSchema = z.strictObject({
  row: z.int().nonnegative().lt(MAX_ROW_COUNT),
  column: z.int().nonnegative().lt(COLUMN_COUNT),
});

const cellContentSchema = cellPositionSchema.extend({ content: contentSchema });

const requestedCellSchema = cellContentSchema.extend({ baseVersion: versionSchema.optional() });

export const sheetChangeSchema = changeOf(cellContentSchema);

export const operationRequestSchema = z.strictObject({
  operationId: z.uuid(),
  baseVersion: versionSchema,
  addressedAt: versionSchema.optional(),
  allOrNothing: z.boolean().optional(),
  change: changeOf(requestedCellSchema),
});

export const sheetRequestSchema = z.union([operationRequestSchema, structureRequestSchema]);

export const operationResultSchema = z.strictObject({
  version: versionSchema,
  rejected: z.array(
    cellContentSchema.extend({ changedBy: z.string(), reason: z.literal('DELETED').optional() }),
  ),
  refusal: structureRefusalSchema.optional(),
});

export const acceptedOperationSchema = z.strictObject({
  version: z.int().positive(),
  operationId: z.uuid(),
  change: sheetChangeSchema,
});

export const loggedOperationSchema = acceptedOperationSchema.extend({
  change: z.union([sheetChangeSchema, structureChangeSchema]),
});

export const missedOperationsQuerySchema = z.strictObject({
  after: z
    .string()
    .regex(/^\d{1,10}$/)
    .transform(Number)
    .pipe(versionSchema),
});

export const missedOperationsSchema = z.strictObject({
  version: versionSchema,
  operations: z.array(acceptedOperationSchema).max(MISSED_OPERATIONS_MAX),
  structureChanges: z.array(savedStructureChangeSchema).optional(),
});

export const missedLogSchema = missedOperationsSchema.extend({
  operations: z.array(loggedOperationSchema).max(MISSED_OPERATIONS_MAX),
});

export const sheetContentSchema = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  role: sheetRoleSchema,
  version: versionSchema,
  rowCount: z.int().positive().max(MAX_ROW_COUNT),
  cells: z.array(cellContentSchema),
});

export type CellContent = z.infer<typeof cellContentSchema>;
export type SheetChange = z.infer<typeof sheetChangeSchema>;
export type RequestedChange = OperationRequest['change'];
export type OperationRequest = z.infer<typeof operationRequestSchema>;
export type SheetRequest = z.infer<typeof sheetRequestSchema>;
export type OperationResult = z.infer<typeof operationResultSchema>;
export type AcceptedOperation = z.infer<typeof acceptedOperationSchema>;
export type LoggedOperation = z.infer<typeof loggedOperationSchema>;
export type MissedOperationsQuery = z.infer<typeof missedOperationsQuerySchema>;
export type MissedOperations = z.infer<typeof missedOperationsSchema>;
export type MissedLog = z.infer<typeof missedLogSchema>;
export type SheetContent = z.infer<typeof sheetContentSchema>;

function changeOf<Cell extends typeof cellContentSchema | typeof requestedCellSchema>(cell: Cell) {
  return z.strictObject({
    type: z.literal('SET_CONTENT'),
    cells: z.array(cell).min(1).max(CHANGED_CELLS_MAX).refine(hasUniqueAddresses),
  });
}

function isStorable(content: string): boolean {
  return !content.includes('\0') && !/\p{Surrogate}/u.test(content);
}

function hasUniqueAddresses(cells: { row: number; column: number }[]): boolean {
  return new Set(cells.map(({ row, column }) => `${row}:${column}`)).size === cells.length;
}
