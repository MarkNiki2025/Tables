import { z } from 'zod';
import { cellFormatSchema } from '../contracts/format.js';

export const rowCellsSchema = z.record(
  z.string().regex(/^\d+$/),
  z.strictObject({
    content: z.string(),
    contentVersion: z.int().nonnegative(),
    format: cellFormatSchema.optional(),
    formatVersion: z.int().positive().optional(),
  }),
);

export type RowCells = z.infer<typeof rowCellsSchema>;
export type StoredCellContent = RowCells[string];

export const EMPTY_CELL: StoredCellContent = { content: '', contentVersion: 0 };
