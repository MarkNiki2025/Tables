import { z } from 'zod';
import { VERSIONS_PER_PAGE } from '../document/limits.js';
import { cellPositionSchema } from './cell.js';
import { csvFileNameSchema } from './csv.js';
import { sheetContentSchema } from './operation.js';
import { movedLinesSchema } from './structure.js';

const savedVersionSchema = z.int().positive();

export const versionSummarySchema = z.union([
  z.strictObject({
    type: z.enum(['SET_CONTENT', 'SET_FORMAT']),
    cellCount: z.int().positive(),
    first: cellPositionSchema,
  }),
  movedLinesSchema,
  z.strictObject({ type: z.literal('SET_COLUMN_WIDTH'), column: cellPositionSchema.shape.column }),
  z.strictObject({ type: z.literal('RESTORE'), version: savedVersionSchema }),
  z.strictObject({ type: z.literal('IMPORT'), fileName: csvFileNameSchema }),
]);

export const versionEntrySchema = z.strictObject({
  version: savedVersionSchema,
  author: z.string(),
  createdAt: z.iso.datetime(),
  summary: versionSummarySchema,
  undoes: savedVersionSchema.optional(),
});

export const versionsQuerySchema = z.strictObject({
  before: z
    .string()
    .regex(/^\d{1,10}$/)
    .transform(Number)
    .pipe(savedVersionSchema)
    .optional(),
});

export const versionsPageSchema = z.strictObject({
  versions: z.array(versionEntrySchema).max(VERSIONS_PER_PAGE),
  hasMore: z.boolean(),
});

export const versionContentSchema = z.strictObject({
  sheet: sheetContentSchema,
  changedCells: z.array(cellPositionSchema),
});

export type VersionSummary = z.infer<typeof versionSummarySchema>;
export type VersionEntry = z.infer<typeof versionEntrySchema>;
export type VersionsQuery = z.infer<typeof versionsQuerySchema>;
export type VersionsPage = z.infer<typeof versionsPageSchema>;
export type VersionContent = z.infer<typeof versionContentSchema>;
