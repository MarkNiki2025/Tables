import { z } from 'zod';
import { COLUMN_COUNT, CONTENT_MAX_LENGTH, MAX_ROW_COUNT } from '../document/limits.js';

export const cellPositionSchema = z.strictObject({
  row: z.int().nonnegative().lt(MAX_ROW_COUNT),
  column: z.int().nonnegative().lt(COLUMN_COUNT),
});

export const cellContentSchema = cellPositionSchema.extend({
  content: z.string().max(CONTENT_MAX_LENGTH).refine(isStorable),
});

export type CellPosition = z.infer<typeof cellPositionSchema>;
export type CellContent = z.infer<typeof cellContentSchema>;

function isStorable(content: string): boolean {
  return !content.includes('\0') && !/\p{Surrogate}/u.test(content);
}
