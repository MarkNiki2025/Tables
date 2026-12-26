import { z } from 'zod';
import { sheetNameSchema } from './sheet.js';
import { localeSchema } from './user.js';

export const CSV_FILE_BYTES_MAX = 20 * 1024 * 1024;
export const CSV_FILE_NAME_MAX_LENGTH = 255;
export const CSV_ENCODINGS = ['utf-8', 'utf-16le', 'utf-16be', 'windows-1251'] as const;
export const CSV_DELIMITERS = ['semicolon', 'comma', 'tab'] as const;

export const csvEncodingSchema = z.enum(CSV_ENCODINGS);
export const csvDelimiterSchema = z.enum(CSV_DELIMITERS);
export const csvFileNameSchema = z.string().trim().min(1).max(CSV_FILE_NAME_MAX_LENGTH);

export const importQuerySchema = z.strictObject({
  name: sheetNameSchema,
  fileName: csvFileNameSchema,
  encoding: csvEncodingSchema,
  delimiter: csvDelimiterSchema,
});

export const exportQuerySchema = z.strictObject({ locale: localeSchema });

export type CsvEncoding = z.infer<typeof csvEncodingSchema>;
export type CsvDelimiter = z.infer<typeof csvDelimiterSchema>;
export type ImportQuery = z.infer<typeof importQuerySchema>;
export type ExportQuery = z.infer<typeof exportQuerySchema>;
