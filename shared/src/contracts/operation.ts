import { z } from 'zod';
import { CHANGED_CELLS_MAX, MAX_ROW_COUNT, MISSED_OPERATIONS_MAX } from '../document/limits.js';
import { cellContentSchema } from './cell.js';
import { sheetRoleSchema } from './sheet.js';
import {
  loggedStructureChangeSchema,
  savedStructureChangeSchema,
  structureRefusalSchema,
  structureRequestSchema,
} from './structure.js';

const versionSchema = z.int().nonnegative();
const savedVersionSchema = z.int().positive();
const rowCountSchema = z.int().positive().max(MAX_ROW_COUNT);

const requestedCellSchema = cellContentSchema.extend({ baseVersion: versionSchema.optional() });

export const sheetChangeSchema = changeOf(cellContentSchema).extend({
  undoes: savedVersionSchema.optional(),
});

export const restoredSheetSchema = z.strictObject({
  type: z.literal('RESTORE'),
  version: savedVersionSchema,
  rowCount: rowCountSchema,
  previousRowCount: rowCountSchema,
  movesLines: z.boolean(),
  undoes: savedVersionSchema.optional(),
});

export const operationRequestSchema = z.strictObject({
  operationId: z.uuid(),
  baseVersion: versionSchema,
  addressedAt: versionSchema,
  allOrNothing: z.boolean().optional(),
  change: changeOf(requestedCellSchema),
});

export const undoRequestSchema = z.strictObject({
  operationId: z.uuid(),
  allOrNothing: z.boolean().optional(),
  change: z.strictObject({ type: z.literal('UNDO'), version: savedVersionSchema }),
});

export const restoreRequestSchema = z.strictObject({
  operationId: z.uuid(),
  change: z.strictObject({ type: z.literal('RESTORE'), version: savedVersionSchema }),
});

export const sheetRequestSchema = z.union([
  operationRequestSchema,
  structureRequestSchema,
  undoRequestSchema,
  restoreRequestSchema,
]);

export const operationResultSchema = z.strictObject({
  version: versionSchema,
  rejected: z.array(
    cellContentSchema.extend({
      changedBy: z.string(),
      reason: z.enum(['DELETED', 'RESTORED']).optional(),
    }),
  ),
  refusal: structureRefusalSchema.optional(),
});

export const acceptedOperationSchema = z.strictObject({
  version: savedVersionSchema,
  operationId: z.uuid(),
  change: sheetChangeSchema,
});

export const loggedOperationSchema = acceptedOperationSchema.extend({
  change: z.union([sheetChangeSchema, loggedStructureChangeSchema, restoredSheetSchema]),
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
  operations: z.array(loggedOperationSchema).max(MISSED_OPERATIONS_MAX),
  structureChanges: z.array(savedStructureChangeSchema),
});

export const missedLogSchema = missedOperationsSchema;

export const sheetContentSchema = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  role: sheetRoleSchema,
  version: versionSchema,
  rowCount: rowCountSchema,
  cells: z.array(cellContentSchema),
});

export type SheetChange = z.infer<typeof sheetChangeSchema>;
export type RequestedChange = OperationRequest['change'];
export type OperationRequest = z.infer<typeof operationRequestSchema>;
export type UndoRequest = z.infer<typeof undoRequestSchema>;
export type RestoreRequest = z.infer<typeof restoreRequestSchema>;
export type RestoredSheet = z.infer<typeof restoredSheetSchema>;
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

function hasUniqueAddresses(cells: { row: number; column: number }[]): boolean {
  return new Set(cells.map(({ row, column }) => `${row}:${column}`)).size === cells.length;
}
