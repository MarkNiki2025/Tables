import { setImmediate } from 'node:timers/promises';
import { TextDecoder } from 'node:util';
import { CSV_FILE_BYTES_MAX, type CsvDelimiter, type CsvEncoding } from '@gridly/shared/contracts';
import { CsvProblemError, CsvReader, type CsvRow } from '@gridly/shared/csv';
import type { Request } from 'express';
import { ApiException } from '#common/filters/api.exception.js';
import { ClientLeftError } from '#common/filters/client-left.error.js';

const PIECE_BYTES = 64 * 1024;

export interface CsvContent {
  rows: CsvRow[];
  cellCount: number;
}

export function refuseUnreadableBody(file: Request): void {
  if (file.body !== undefined) {
    throw new ApiException({ code: 'VALIDATION_FAILED', params: { fields: [] } });
  }
  if (Number(file.headers['content-length'] ?? 0) > CSV_FILE_BYTES_MAX) throw tooLarge();
}

export async function readCsv(
  file: Request,
  { encoding, delimiter }: { encoding: CsvEncoding; delimiter: CsvDelimiter },
  signal: AbortSignal,
): Promise<CsvContent> {
  const reader = new CsvReader(delimiter);
  const decode = textDecoder(encoding);
  const rows: CsvRow[] = [];
  try {
    for await (const piece of piecesOf(file)) {
      signal.throwIfAborted();
      rows.push(...reader.read(decode(piece)));
      await setImmediate();
    }
    rows.push(...reader.read(decode()), ...reader.finish());
  } catch (error) {
    if (file.destroyed && !file.complete) throw new ClientLeftError();
    throw error instanceof CsvProblemError ? toApiException(error) : error;
  }
  return { rows, cellCount: reader.cellCount };
}

async function* piecesOf(file: Request): AsyncGenerator<Buffer> {
  const chunks = file.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>;
  let size = 0;
  for await (const chunk of chunks) {
    size += chunk.length;
    if (size > CSV_FILE_BYTES_MAX) throw tooLarge();
    for (let from = 0; from < chunk.length; from += PIECE_BYTES) {
      yield chunk.subarray(from, from + PIECE_BYTES);
    }
  }
}

function textDecoder(encoding: CsvEncoding): (piece?: Buffer) => string {
  const decoder = new TextDecoder(encoding, { fatal: true });
  return (piece) => {
    try {
      return piece ? decoder.decode(piece, { stream: true }) : decoder.decode();
    } catch {
      throw new CsvProblemError({ code: 'CSV_NOT_TEXT' });
    }
  };
}

function toApiException({ problem }: CsvProblemError): ApiException {
  return new ApiException(
    'line' in problem ? { code: problem.code, params: { line: problem.line } } : problem,
  );
}

function tooLarge(): ApiException {
  return new ApiException({ code: 'CSV_TOO_LARGE' });
}
