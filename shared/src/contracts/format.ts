import { z } from 'zod';
import { COLUMN_COUNT, COLUMN_WIDTH_MAX, COLUMN_WIDTH_MIN } from '../document/limits.js';
import { cellPositionSchema } from './cell.js';

export const ALIGNMENTS = ['LEFT', 'CENTER', 'RIGHT'] as const;
export const NUMBER_FORMATS = ['NUMBER', 'CURRENCY', 'PERCENT'] as const;
export const FILL_COLORS = [
  'RED',
  'ORANGE',
  'YELLOW',
  'GREEN',
  'TEAL',
  'BLUE',
  'PURPLE',
  'GRAY',
] as const;

export const cellFormatSchema = z
  .strictObject({
    bold: z.literal(true).optional(),
    italic: z.literal(true).optional(),
    align: z.enum(ALIGNMENTS).optional(),
    number: z.enum(NUMBER_FORMATS).optional(),
    fill: z.enum(FILL_COLORS).optional(),
  })
  .refine((format) => Object.values(format).some((value) => value !== undefined));

export const formattedCellSchema = cellPositionSchema.extend({
  format: cellFormatSchema.nullable(),
});

export const columnWidthSchema = z.int().min(COLUMN_WIDTH_MIN).max(COLUMN_WIDTH_MAX);

export const columnWidthsSchema = z.record(
  z
    .string()
    .regex(/^\d{1,2}$/)
    .refine((column) => Number(column) < COLUMN_COUNT),
  columnWidthSchema,
);

export const sheetLookSchema = z.strictObject({
  formats: z.array(formattedCellSchema),
  columnWidths: columnWidthsSchema.optional(),
});

export type CellFormat = z.infer<typeof cellFormatSchema>;
export type FormattedCell = z.infer<typeof formattedCellSchema>;
export type ColumnWidths = z.infer<typeof columnWidthsSchema>;
export type SheetLook = z.infer<typeof sheetLookSchema>;
