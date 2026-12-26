import { parentPort } from 'node:worker_threads';
import { SheetCalculator, toText } from '@gridly/shared/calc';
import type { CellContent, Locale } from '@gridly/shared/contracts';
import { CSV_START, csvLine } from '@gridly/shared/csv';

export type ExportRequest =
  { type: 'CELLS'; cells: CellContent[] } | { type: 'COMPUTE'; locale: Locale };

export type ExportAnswer =
  { type: 'PIECE'; text: string } | { type: 'DONE' } | { type: 'TOO_LARGE' };

const PIECE_LENGTH = 64 * 1024;
const FILE_LENGTH_MAX = 100_000_000;

const cells: CellContent[] = [];

parentPort?.on('message', (request: ExportRequest) => {
  if (request.type === 'COMPUTE') compute(request.locale);
  else for (const cell of request.cells) cells.push(cell);
});

function compute(locale: Locale): void {
  let fileLength = 0;
  for (const text of piecesOf(locale)) {
    fileLength += text.length;
    if (fileLength > FILE_LENGTH_MAX) return answer({ type: 'TOO_LARGE' });
    answer({ type: 'PIECE', text });
  }
  answer({ type: 'DONE' });
}

function* piecesOf(locale: Locale): Generator<string> {
  const calculator = new SheetCalculator();
  let rowCount = 0;
  let columnCount = 0;
  for (const { row, column, value } of calculator.update(cells)) {
    if (toText(value) === '') continue;
    rowCount = Math.max(rowCount, row + 1);
    columnCount = Math.max(columnCount, column + 1);
  }

  let piece = CSV_START;
  for (let row = 0; row < rowCount; row += 1) {
    const values = Array.from({ length: columnCount }, (_, column) =>
      calculator.valueAt({ row, column }),
    );
    piece += csvLine(values, locale);
    if (piece.length < PIECE_LENGTH) continue;
    yield piece;
    piece = '';
  }
  if (piece !== '') yield piece;
}

function answer(message: ExportAnswer): void {
  parentPort?.postMessage(message);
}
