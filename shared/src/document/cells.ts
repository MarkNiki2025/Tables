import { z } from 'zod';

export const rowCellsSchema = z.record(
  z.string().regex(/^\d+$/),
  z.strictObject({ content: z.string(), contentVersion: z.int().positive() }),
);

export type RowCells = z.infer<typeof rowCellsSchema>;
