import { extname } from 'node:path';
import { Worker } from 'node:worker_threads';
import type { CellContent, Locale } from '@gridly/shared/contracts';
import { ApiException } from '#common/filters/api.exception.js';
import type { ExportAnswer, ExportRequest } from './export-worker.js';

const COMPUTATION_MS_MAX = 5_000;
const WORKER_MEMORY_MB = 512;
const WORKER_FILE = new URL(`./export-worker${extname(import.meta.url)}`, import.meta.url);

type ReadCells = (send: (cells: CellContent[]) => void) => Promise<void>;

export async function computeCsv(
  readCells: ReadCells,
  locale: Locale,
  signal: AbortSignal,
): Promise<string[]> {
  signal.throwIfAborted();
  const worker = new Worker(WORKER_FILE, {
    resourceLimits: { maxOldGenerationSizeMb: WORKER_MEMORY_MB },
  });
  const ask = (request: ExportRequest) => worker.postMessage(request);
  const stop = () => void worker.terminate();
  const computed = collectPieces(worker, signal);
  computed.catch(() => undefined);
  signal.addEventListener('abort', stop, { once: true });
  let timer: NodeJS.Timeout | undefined;
  try {
    await readCells((cells) => ask({ type: 'CELLS', cells }));
    timer = setTimeout(stop, COMPUTATION_MS_MAX);
    ask({ type: 'COMPUTE', locale });
    return await computed;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
    await worker.terminate();
  }
}

function collectPieces(worker: Worker, signal: AbortSignal): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const pieces: string[] = [];
    worker.on('message', (answer: ExportAnswer) => {
      if (answer.type === 'PIECE') pieces.push(answer.text);
      else if (answer.type === 'DONE') resolve(pieces);
      else if (answer.type === 'TOO_LARGE') reject(tooSlow());
    });
    worker.once('error', (error: NodeJS.ErrnoException) =>
      reject(error.code === 'ERR_WORKER_OUT_OF_MEMORY' ? tooSlow() : error),
    );
    worker.once('exit', () => reject(signal.aborted ? (signal.reason as Error) : tooSlow()));
  });
}

function tooSlow(): ApiException {
  return new ApiException({ code: 'EXPORT_TOO_SLOW' });
}
