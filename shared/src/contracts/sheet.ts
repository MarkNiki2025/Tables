import { z } from 'zod';

export const SHEET_NAME_MAX_LENGTH = 100;

export const sheetRoleSchema = z.enum(['OWNER', 'EDITOR', 'VIEWER']);

const VISIBLE_CHARACTERS = /^\P{Cc}*$/u;

export function lineOfText(maxLength: number) {
  return z.string().trim().min(1).max(maxLength).regex(VISIBLE_CHARACTERS);
}

export const sheetNameSchema = lineOfText(SHEET_NAME_MAX_LENGTH);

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
