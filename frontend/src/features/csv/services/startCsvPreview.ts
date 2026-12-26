import { tooLarge, type CsvChoice, type CsvPreview } from './parseCsv';

export interface PreviewRequest {
  file: Blob;
  choice: CsvChoice;
}

export interface PreviewWorker {
  run: (request: PreviewRequest, answer: (preview: CsvPreview) => void) => void;
  stop: () => void;
}

function startPreviewWorker(): PreviewWorker {
  const worker = new Worker(new URL('./preview.worker.ts', import.meta.url), { type: 'module' });
  return {
    run(request, answer) {
      worker.addEventListener('message', (event: MessageEvent<CsvPreview>) => answer(event.data));
      worker.addEventListener('error', () =>
        answer({ ok: false, ...request.choice, problem: { code: 'CSV_NOT_TEXT' } }),
      );
      worker.postMessage(request);
    },
    stop: () => worker.terminate(),
  };
}

export function startCsvPreview(
  request: PreviewRequest,
  answer: (preview: CsvPreview) => void,
  startWorker: () => PreviewWorker = startPreviewWorker,
): () => void {
  const refused = tooLarge(request.file.size, request.choice);
  if (refused) {
    answer(refused);
    return () => {};
  }
  const worker = startWorker();
  let cancelled = false;
  const stop = () => {
    cancelled = true;
    worker.stop();
  };
  worker.run(request, (preview) => {
    if (cancelled) return;
    stop();
    answer(preview);
  });
  return stop;
}
