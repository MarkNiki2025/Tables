import { parseCsv } from './parseCsv';
import type { PreviewRequest } from './startCsvPreview';

addEventListener('message', (event: MessageEvent<PreviewRequest>) => {
  const { file, choice } = event.data;
  void file.arrayBuffer().then(
    (buffer) => postMessage(parseCsv(new Uint8Array(buffer), choice)),
    () => postMessage({ ok: false, ...choice, problem: { code: 'FILE_CHANGED' } }),
  );
});
