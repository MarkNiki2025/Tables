import { z } from 'zod';

export const SHEET_NAME_MAX_LENGTH = 100;

export const sheetRoleSchema = z.enum(['OWNER', 'EDITOR', 'VIEWER']);

export const sheetNameSchema = z.string().trim().min(1).max(SHEET_NAME_MAX_LENGTH);

export const createSheetRequestSchema = z.strictObject({ name: sheetNameSchema });

export const renameSheetRequestSchema = z.strictObject({ name: sheetNameSchema });

export const sheetSummarySchema = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  role: sheetRoleSchema,
  updatedAt: z.iso.datetime(),
});

export const sheetListSchema = z.array(sheetSummarySchema);

export type SheetRole = z.infer<typeof sheetRoleSchema>;
export type SheetSummary = z.infer<typeof sheetSummarySchema>;
export type CreateSheetRequest = z.infer<typeof createSheetRequestSchema>;
export type RenameSheetRequest = z.infer<typeof renameSheetRequestSchema>;
