import type { CsvDelimiter } from '../contracts/csv.js';

export const DELIMITER_CHARACTERS: Record<CsvDelimiter, string> = {
  semicolon: ';',
  tab: '\t',
  comma: ',',
};

const SAMPLE_ROWS = 20;
const DELIMITERS: CsvDelimiter[] = ['semicolon', 'tab', 'comma'];

export function detectDelimiter(start: string): CsvDelimiter {
  const rows = sampleRows(start);
  let best: { delimiter: CsvDelimiter; evenness: number } = { delimiter: 'comma', evenness: 0 };
  for (const delimiter of DELIMITERS) {
    const evenness = evennessOf(rows, DELIMITER_CHARACTERS[delimiter]);
    if (evenness > best.evenness) best = { delimiter, evenness };
  }
  return best.delimiter;
}

function sampleRows(start: string): string[] {
  const unquoted = start.replace(/"[^"]*(?:"|$)/g, '');
  return unquoted
    .split(/\r\n|\r|\n/)
    .filter((row) => row !== '')
    .slice(0, SAMPLE_ROWS);
}

function evennessOf(rows: string[], character: string): number {
  const rowsByCount = new Map<number, number>();
  for (const row of rows) {
    const count = row.split(character).length - 1;
    if (count > 0) rowsByCount.set(count, (rowsByCount.get(count) ?? 0) + 1);
  }
  return Math.max(0, ...rowsByCount.values());
}
