export type CsvProblem =
  | { code: 'CSV_NOT_TEXT' | 'CSV_TOO_MANY_ROWS' | 'CSV_TOO_MANY_CELLS' }
  | { code: 'CSV_TOO_MANY_COLUMNS' | 'CSV_CELL_TOO_LONG' | 'CSV_BROKEN_QUOTES'; line: number };

export class CsvProblemError extends Error {
  constructor(readonly problem: CsvProblem) {
    super(problem.code);
  }
}
