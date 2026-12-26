import { afterEach, describe, expect, it, vi } from 'vitest';
import { errorCodeOf } from '@entities/http';
import { importSheet } from '@entities/sheet/api';
import { parseCsv, type CsvPreview } from '@/features/csv/services/parseCsv';
import { startCsvPreview, type PreviewWorker } from '@/features/csv/services/startCsvPreview';

const AUTOMATIC = { encoding: null, delimiter: null };

const utf8 = (text: string) => new TextEncoder().encode(text);

describe('CSV import', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('chooses the encoding by the byte order mark, then UTF-8, then Windows-1251', () => {
    const cyrillic = new Uint8Array([0xc4, 0xee, 0xf5, 0xb3, 0xe4]);
    const utf16 = new Uint8Array([0xff, 0xfe, 0x14, 0x04]);

    expect(parseCsv(cyrillic, AUTOMATIC)).toMatchObject({
      encoding: 'windows-1251',
      rows: [{ row: 0, contents: ['Дохід'] }],
    });
    expect(parseCsv(utf8('Дохід'), AUTOMATIC)).toMatchObject({ encoding: 'utf-8' });
    expect(parseCsv(utf16, AUTOMATIC)).toMatchObject({
      encoding: 'utf-16le',
      rows: [{ contents: ['Д'] }],
    });
  });

  it('reports the line of a broken quote', () => {
    expect(parseCsv(utf8('a;b\nc;"d'), AUTOMATIC)).toMatchObject({
      ok: false,
      problem: { code: 'CSV_BROKEN_QUOTES', line: 2 },
    });
  });

  it('ignores the answer of a preview that a newer choice replaced', () => {
    const answers: ((preview: CsvPreview) => void)[] = [];
    const shown: CsvPreview[] = [];
    const startWorker = (): PreviewWorker => ({
      run: (_, answer) => answers.push(answer),
      stop: () => {},
    });
    const request = { file: new Blob(['a']), choice: AUTOMATIC };
    const older = parseCsv(utf8('old'), AUTOMATIC);
    const newer = parseCsv(utf8('new'), AUTOMATIC);

    const cancel = startCsvPreview(request, (preview) => shown.push(preview), startWorker);
    cancel();
    startCsvPreview(request, (preview) => shown.push(preview), startWorker);
    answers[1]?.(newer);
    answers[0]?.(older);

    expect(shown).toEqual([newer]);
  });

  it('reads a 413 page from the proxy as a file that is too large', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve(new Response('<html>Request Entity Too Large</html>', { status: 413 })),
    );
    const query = {
      name: 'a',
      fileName: 'a.csv',
      encoding: 'utf-8',
      delimiter: 'comma',
    } as const;

    const error: unknown = await importSheet({ query, file: new Blob(['a']) }).catch(
      (reason: unknown) => reason,
    );

    expect(errorCodeOf(error)).toBe('CSV_TOO_LARGE');
  });
});
