import { z } from 'zod';
import {
  CHANGED_CELLS_MAX,
  COLUMN_COUNT,
  FILLED_CELLS_MAX,
  MAX_ROW_COUNT,
  MISSED_OPERATIONS_MAX,
} from '../document/limits.js';
import { cellContentSchema } from './cell.js';
import { csvFileNameSchema } from './csv.js';
import { columnWidthSchema, columnWidthsSchema, formattedCellSchema } from './format.js';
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
const requestedFormatSchema = formattedCellSchema.extend({
  baseVersion: versionSchema.optional(),
});

export const sheetChangeSchema = changeOf(cellContentSchema, formattedCellSchema).safeExtend({
  undoes: savedVersionSchema.optional(),
});

export const columnWidthChangeSchema = z.strictObject({
  type: z.literal('SET_COLUMN_WIDTH'),
  column: z.int().nonnegative().lt(COLUMN_COUNT),
  width: columnWidthSchema.nullable(),
});

export const loggedColumnWidthSchema = columnWidthChangeSchema.extend({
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

export const importedSheetSchema = z.strictObject({
  type: z.literal('IMPORT'),
  fileName: csvFileNameSchema,
  rowCount: rowCountSchema,
  cellCount: z.int().nonnegative().max(FILLED_CELLS_MAX),
});

export const operationRequestSchema = z.strictObject({
  operationId: z.uuid(),
  baseVersion: versionSchema,
  addressedAt: versionSchema,
  allOrNothing: z.boolean().optional(),
  change: changeOf(requestedCellSchema, requestedFormatSchema),
});

export const columnWidthRequestSchema = z.strictObject({
  operationId: z.uuid(),
  addressedAt: versionSchema,
  change: columnWidthChangeSchema,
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
  columnWidthRequestSchema,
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
  rejectedFormats: z
    .array(
      formattedCellSchema.extend({
        changedBy: z.string(),
        reason: z.enum(['DELETED', 'RESTORED']).optional(),
      }),
    )
    .optional(),
  refusal: structureRefusalSchema.optional(),
});

export const acceptedOperationSchema = z.strictObject({
  version: savedVersionSchema,
  operationId: z.uuid(),
  change: sheetChangeSchema,
});

export const loggedOperationSchema = acceptedOperationSchema.extend({
  change: z.union([
    sheetChangeSchema,
    loggedStructureChangeSchema,
    loggedColumnWidthSchema,
    restoredSheetSchema,
    importedSheetSchema,
  ]),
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
  formats: z.array(formattedCellSchema).default([]),
  columnWidths: columnWidthsSchema.default({}),
});

export type SheetChange = z.infer<typeof sheetChangeSchema>;
export type RequestedChange = OperationRequest['change'];
export type OperationRequest = z.infer<typeof operationRequestSchema>;
export type ColumnWidthChange = z.infer<typeof columnWidthChangeSchema>;
export type ColumnWidthRequest = z.infer<typeof columnWidthRequestSchema>;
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

function changeOf<
  Cell extends typeof cellContentSchema | typeof requestedCellSchema,
  Format extends typeof formattedCellSchema | typeof requestedFormatSchema,
>(cell: Cell, format: Format) {
  return z
    .strictObject({
      type: z.literal('SET_CONTENT'),
      cells: z.array(cell).max(CHANGED_CELLS_MAX).refine(hasUniqueAddresses),
      formats: z.array(format).min(1).max(CHANGED_CELLS_MAX).refine(hasUniqueAddresses).optional(),
    })
    .refine(({ cells, formats }) => cells.length > 0 || formats !== undefined);
}

function hasUniqueAddresses(cells: { row: number; column: number }[]): boolean {
  return new Set(cells.map(({ row, column }) => `${row}:${column}`)).size === cells.length;
}
