import { describe, expect, it } from 'vitest';
import { readTypedValue, type CellValue } from '../../calc/values.js';
import type { CsvDelimiter, Locale } from '../../contracts/index.js';
import { CONTENT_MAX_LENGTH, FILLED_CELLS_MAX, MAX_ROW_COUNT } from '../../document/limits.js';
import { CsvProblemError, CsvReader, csvLine, detectDelimiter, exportDelimiter } from '../index.js';

function read(pieces: string[], delimiter: CsvDelimiter = 'comma') {
  const reader = new CsvReader(delimiter);
  const rows = [...pieces.flatMap((piece) => reader.read(piece)), ...reader.finish()];
  return { rows, cells: reader.cellCount, madeText: reader.madeTextCount };
}

function problemOf(...pieces: string[]) {
  try {
    read(pieces);
  } catch (error) {
    if (error instanceof CsvProblemError) return error.problem;
    throw error;
  }
  return null;
}

describe('reading CSV', () => {
  const tricky =
    'name,"a, ""b""",\r\n"two\r\nlines",5" pipe,"x"y\r\r"",last\n\n"\r","\n",""""\r\n"end"';

  it('reads quotes, line breaks in cells and every line ending', () => {
    expect(read([tricky])).toEqual({
      rows: [
        { row: 0, contents: ['name', 'a, "b"', ''] },
        { row: 1, contents: ['two\r\nlines', '5" pipe', 'xy'] },
        { row: 3, contents: ['', 'last'] },
        { row: 5, contents: ['\r', '\n', '"'] },
        { row: 6, contents: ['end'] },
      ],
      cells: 10,
      madeText: 0,
    });
  });

  it('gives the same result and the same line numbers wherever the text is cut', () => {
    const broken = `${tricky}\r\n"open`;
    const problem = { code: 'CSV_BROKEN_QUOTES', line: 11 };
    expect(problemOf(broken)).toEqual(problem);
    expect(read([...tricky])).toEqual(read([tricky]));
    expect(problemOf(...broken)).toEqual(problem);
    for (let cut = 0; cut <= tricky.length; cut++) {
      expect(read([tricky.slice(0, cut), tricky.slice(cut)])).toEqual(read([tricky]));
    }
  });

  it.each([
    ['CSV_NOT_TEXT', 'PK\0'],
    ['CSV_TOO_MANY_ROWS', `${'\n'.repeat(MAX_ROW_COUNT)}a`],
    ['CSV_TOO_MANY_CELLS', `${'a,'.repeat(25)}a\n`.repeat(FILLED_CELLS_MAX / 26) + 'a'],
    ['CSV_TOO_MANY_COLUMNS', `a\n${','.repeat(26)}a`],
    ['CSV_CELL_TOO_LONG', `a\n${'a'.repeat(CONTENT_MAX_LENGTH + 1)}`],
    ['CSV_CELL_TOO_LONG', `a\n=${'a'.repeat(CONTENT_MAX_LENGTH - 1)}`],
  ])('refuses the whole file with %s', (code, text) => {
    expect(problemOf(text)).toMatchObject({ code });
  });

  it('accepts empty rows and columns outside the sheet', () => {
    expect(read([`a${','.repeat(40)}${'\n'.repeat(MAX_ROW_COUNT + 5)}`]).cells).toBe(1);
  });
});

describe('dangerous text', () => {
  it.each([
    ['=1+1', "'=1+1", 1],
    ['+380441234567', "'+380441234567", 1],
    ['@name', "'@name", 1],
    ['-5', '-5', 0],
    ['-cmd', '-cmd', 0],
    ["'=1+1", "'=1+1", 0],
    ["'quoted'", "''quoted'", 0],
  ])('imports %j as %j', (text, content, madeText) => {
    const result = read([text]);
    expect(result.rows[0]?.contents).toEqual([content]);
    expect(result.madeText).toBe(madeText);
  });

  it.each<[CellValue, string]>([
    ['=1+1', "'=1+1"],
    ['+1', "'+1"],
    ['-cmd', "'-cmd"],
    ['@name', "'@name"],
    ['\tx', `"'\tx"`],
    ['\r=1', `"'\r=1"`],
    [-5.5, '-5.5'],
    [{ error: '#DIV/0!' }, '#DIV/0!'],
    [null, ''],
  ])('exports %j as %j', (value, text) => {
    expect(csvLine([value], 'en')).toBe(`${text}\r\n`);
  });

  it('quotes a decimal comma only when the comma separates cells', () => {
    expect(csvLine([1.5, 'a, b', 'c;d'], 'uk')).toBe('1,5;a, b;"c;d"\r\n');
    expect(csvLine([1.5, 'a, b', 'c;d'], 'en')).toBe('1.5,"a, b",c;d\r\n');
  });

  it.each<Locale>(['uk', 'en'])('reads its own %s export back unchanged', (locale) => {
    const values: CellValue[] = [
      -12.5,
      0.1,
      true,
      'Їжак; "ґанок", ь',
      'two\nlines',
      '=1+1',
      "'=1+1",
      "''-x",
      "'",
      "'a",
      '-',
      '+5',
      '\tx',
    ];
    const { rows } = read([csvLine(values, locale)], exportDelimiter(locale));
    expect(rows[0]?.contents.map(readTypedValue)).toEqual(values);
  });
});

describe('numbers and delimiters', () => {
  it('reads a decimal comma only when the comma does not separate cells', () => {
    expect(read(['12,5;"1,5"'], 'semicolon').rows[0]?.contents).toEqual(['12.5', '1.5']);
    expect(read(['"12,5"']).rows[0]?.contents).toEqual(['12,5']);
  });

  it.each<[CsvDelimiter, string]>([
    ['semicolon', 'Name;Q1;Q2\nA;1,5;2,5\nB;3,5;4,5'],
    ['semicolon', '1,5;2,5\n3,5;4,5'],
    ['comma', 'a,"x;y;z",c\nd,"e;f",g'],
    ['tab', 'a\tb, c\nd\te'],
    ['comma', 'one column'],
  ])('finds %s', (delimiter, text) => {
    expect(detectDelimiter(text)).toBe(delimiter);
  });
});
