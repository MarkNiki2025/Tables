import { z } from 'zod';
import {
  CHANGED_CELLS_MAX,
  COLUMN_COUNT,
  CONTENT_MAX_LENGTH,
  MAX_ROW_COUNT,
} from '../document/limits.js';
import { sheetRoleSchema } from './sheet.js';

const versionSchema = z.int().nonnegative();

const contentSchema = z.string().max(CONTENT_MAX_LENGTH).refine(isStorable);

const cellContentSchema = z.strictObject({
  row: z.int().nonnegative().lt(MAX_ROW_COUNT),
  column: z.int().nonnegative().lt(COLUMN_COUNT),
  content: contentSchema,
});

export const sheetChangeSchema = z.strictObject({
  type: z.literal('SET_CONTENT'),
  cells: z.array(cellContentSchema).min(1).max(CHANGED_CELLS_MAX).refine(hasUniqueAddresses),
});

export const operationRequestSchema = z.strictObject({
  operationId: z.uuid(),
  baseVersion: versionSchema,
  change: sheetChangeSchema,
});

export const operationResultSchema = z.strictObject({
  version: versionSchema,
  rejected: z.array(cellContentSchema.extend({ changedBy: z.string() })),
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
export type OperationRequest = z.infer<typeof operationRequestSchema>;
export type OperationResult = z.infer<typeof operationResultSchema>;
export type SheetContent = z.infer<typeof sheetContentSchema>;

function isStorable(content: string): boolean {
  return !content.includes('\0') && !/\p{Surrogate}/u.test(content);
}

function hasUniqueAddresses(cells: { row: number; column: number }[]): boolean {
  return new Set(cells.map(({ row, column }) => `${row}:${column}`)).size === cells.length;
}
