import { CSV_FILE_BYTES_MAX, type CsvDelimiter, type CsvEncoding } from '@gridly/shared/contracts';
import {
  CsvProblemError,
  CsvReader,
  detectDelimiter,
  type CsvProblem,
  type CsvRow,
} from '@gridly/shared/csv';

export const PREVIEW_ROWS = 20;

const DELIMITER_SAMPLE_LENGTH = 64 * 1024;

const BYTE_ORDER_MARKS: [CsvEncoding, number[]][] = [
  ['utf-8', [0xef, 0xbb, 0xbf]],
  ['utf-16le', [0xff, 0xfe]],
  ['utf-16be', [0xfe, 0xff]],
];

export interface CsvChoice {
  encoding: CsvEncoding | null;
  delimiter: CsvDelimiter | null;
}

export interface CsvSummary {
  rows: CsvRow[];
  rowCount: number;
  columnCount: number;
  madeTextCount: number;
}

export type CsvPreview =
  | ({ ok: true; encoding: CsvEncoding; delimiter: CsvDelimiter } & CsvSummary)
  | {
      ok: false;
      encoding: CsvEncoding | null;
      delimiter: CsvDelimiter | null;
      problem: CsvProblem | { code: 'CSV_TOO_LARGE' | 'FILE_CHANGED' };
    };

export function tooLarge(size: number, choice: CsvChoice): CsvPreview | null {
  if (size <= CSV_FILE_BYTES_MAX) return null;
  return { ok: false, ...choice, problem: { code: 'CSV_TOO_LARGE' } };
}

function decode(bytes: Uint8Array, encoding: CsvEncoding): string | null {
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

function detectEncoding(bytes: Uint8Array): CsvEncoding {
  const marked = BYTE_ORDER_MARKS.find(([, mark]) =>
    mark.every((byte, index) => bytes[index] === byte),
  );
  if (marked) return marked[0];
  return decode(bytes, 'utf-8') === null ? 'windows-1251' : 'utf-8';
}

function summarize(text: string, delimiter: CsvDelimiter): CsvSummary {
  const reader = new CsvReader(delimiter);
  const rows: CsvRow[] = [];
  let rowCount = 0;
  let columnCount = 0;
  for (const read of [() => reader.read(text), () => reader.finish()]) {
    for (const row of read()) {
      rowCount = row.row + 1;
      columnCount = Math.max(columnCount, row.contents.findLastIndex((cell) => cell !== '') + 1);
      if (rows.length < PREVIEW_ROWS) rows.push(row);
    }
  }
  return { rows, rowCount, columnCount, madeTextCount: reader.madeTextCount };
}

export function parseCsv(bytes: Uint8Array, choice: CsvChoice): CsvPreview {
  const encoding = choice.encoding ?? detectEncoding(bytes);
  const text = decode(bytes, encoding);
  if (text === null) {
    return { ok: false, encoding, delimiter: choice.delimiter, problem: { code: 'CSV_NOT_TEXT' } };
  }
  const delimiter = choice.delimiter ?? detectDelimiter(text.slice(0, DELIMITER_SAMPLE_LENGTH));
  try {
    return { ok: true, encoding, delimiter, ...summarize(text, delimiter) };
  } catch (error) {
    if (!(error instanceof CsvProblemError)) throw error;
    return { ok: false, encoding, delimiter, problem: error.problem };
  }
}
