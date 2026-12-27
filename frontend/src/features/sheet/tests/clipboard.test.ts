import { describe, expect, it } from 'vitest';
import { parseTsv, toTsv } from '@features/sheet/grid/clipboard';

describe('TSV', () => {
  it('quotes cells with tabs, quotes and line breaks and reads them back', () => {
    const rows = [
      ['1,5', 'say "hi"', 'a\tb'],
      ['line\nbreak', '', '=SUM(A1:A2)'],
    ];

    const text = toTsv(rows);

    expect(text).toBe('1,5\t"say ""hi"""\t"a\tb"\n"line\nbreak"\t\t=SUM(A1:A2)');
    expect(parseTsv(text)).toEqual(rows);
  });

  it('reads both kinds of line breaks and ignores the last one', () => {
    expect(parseTsv('a\tb\r\nc\td\r\n')).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
    expect(parseTsv('a\nb\n')).toEqual([['a'], ['b']]);
    expect(parseTsv('"x\r\ny"\tz')).toEqual([['x\r\ny', 'z']]);
  });

  it('keeps empty cells at the end of a row and reads nothing from empty text', () => {
    expect(parseTsv('a\t\t\n\tb')).toEqual([
      ['a', '', ''],
      ['', 'b'],
    ]);
    expect(parseTsv('')).toEqual([]);
  });
});
