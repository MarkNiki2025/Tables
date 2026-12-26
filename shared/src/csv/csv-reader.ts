import type { CsvDelimiter } from '../contracts/csv.js';
import {
  COLUMN_COUNT,
  CONTENT_MAX_LENGTH,
  FILLED_CELLS_MAX,
  MAX_ROW_COUNT,
} from '../document/limits.js';
import { importedCell } from './cell-text.js';
import { CsvProblemError } from './csv-problem.js';
import { DELIMITER_CHARACTERS } from './delimiters.js';

export interface CsvRow {
  row: number;
  contents: string[];
}

type FieldState = 'EMPTY' | 'PLAIN' | 'QUOTED' | 'QUOTE_CLOSED';

export class CsvReader {
  private readonly separator: string;
  private readonly fieldEnd: RegExp;
  private state: FieldState = 'EMPTY';
  private field = '';
  private fieldLine = 1;
  private contents: string[] = [];
  private column = 0;
  private row = 0;
  private line = 1;
  private endedWithReturn = false;
  private filled = 0;
  private madeText = 0;

  constructor(private readonly delimiter: CsvDelimiter) {
    this.separator = DELIMITER_CHARACTERS[delimiter];
    this.fieldEnd = new RegExp(`[${this.separator}\\r\\n]`, 'g');
  }

  get cellCount(): number {
    return this.filled;
  }

  get madeTextCount(): number {
    return this.madeText;
  }

  read(text: string): CsvRow[] {
    if (text.includes('\0')) throw new CsvProblemError({ code: 'CSV_NOT_TEXT' });
    const rows: CsvRow[] = [];
    let position = 0;
    while (position < text.length) {
      position =
        this.state === 'QUOTED'
          ? this.readQuoted(text, position)
          : this.readUnquoted(text, position, rows);
    }
    return rows;
  }

  finish(): CsvRow[] {
    if (this.state === 'QUOTED') {
      throw new CsvProblemError({ code: 'CSV_BROKEN_QUOTES', line: this.fieldLine });
    }
    const rows: CsvRow[] = [];
    if (this.state !== 'EMPTY' || this.column > 0) this.endRow(rows);
    return rows;
  }

  private readQuoted(text: string, position: number): number {
    const quote = text.indexOf('"', position);
    const end = quote === -1 ? text.length : quote;
    this.append(text.slice(position, end));
    this.countLines(text.slice(position, end));
    if (quote === -1) return end;
    this.state = 'QUOTE_CLOSED';
    this.endedWithReturn = false;
    return quote + 1;
  }

  private readUnquoted(text: string, position: number, rows: CsvRow[]): number {
    const character = text[position];
    const finishesLineBreak = this.endedWithReturn && character === '\n';
    this.endedWithReturn = false;
    if (finishesLineBreak) return position + 1;

    if (character === '"' && this.state !== 'PLAIN') {
      if (this.state === 'QUOTE_CLOSED') this.append('"');
      this.state = 'QUOTED';
      return position + 1;
    }
    if (character === this.separator) {
      this.endField();
      return position + 1;
    }
    if (character === '\n' || character === '\r') {
      this.endRow(rows);
      this.line += 1;
      this.fieldLine = this.line;
      this.endedWithReturn = character === '\r';
      return position + 1;
    }
    this.fieldEnd.lastIndex = position;
    const end = this.fieldEnd.exec(text)?.index ?? text.length;
    this.append(text.slice(position, end));
    this.state = 'PLAIN';
    return end;
  }

  private append(text: string): void {
    this.field += text;
    this.refuseTooLong(this.field);
  }

  private countLines(text: string): void {
    if (text === '') return;
    const continuesLineBreak = this.endedWithReturn && text.startsWith('\n');
    const breaks = text.match(/\r\n|\r|\n/g)?.length ?? 0;
    this.line += continuesLineBreak ? breaks - 1 : breaks;
    this.endedWithReturn = text.endsWith('\r');
  }

  private endField(): void {
    const { content, becameText } = importedCell(this.field, this.delimiter);
    this.refuseTooLong(content);
    if (content !== '') this.countFilled();
    if (becameText) this.madeText += 1;
    if (this.column < COLUMN_COUNT) this.contents.push(content);
    this.column += 1;
    this.field = '';
    this.fieldLine = this.line;
    this.state = 'EMPTY';
  }

  private endRow(rows: CsvRow[]): void {
    this.endField();
    if (this.contents.some((content) => content !== '')) {
      rows.push({ row: this.row, contents: this.contents });
    }
    this.contents = [];
    this.column = 0;
    this.row += 1;
  }

  private countFilled(): void {
    this.filled += 1;
    if (this.column >= COLUMN_COUNT) {
      throw new CsvProblemError({ code: 'CSV_TOO_MANY_COLUMNS', line: this.fieldLine });
    }
    if (this.row >= MAX_ROW_COUNT) throw new CsvProblemError({ code: 'CSV_TOO_MANY_ROWS' });
    if (this.filled > FILLED_CELLS_MAX) throw new CsvProblemError({ code: 'CSV_TOO_MANY_CELLS' });
  }

  private refuseTooLong(content: string): void {
    if (content.length <= CONTENT_MAX_LENGTH) return;
    throw new CsvProblemError({ code: 'CSV_CELL_TOO_LONG', line: this.fieldLine });
  }
}
