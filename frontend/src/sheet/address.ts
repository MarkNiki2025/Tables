const FIRST_COLUMN_CODE = 'A'.charCodeAt(0);

export function columnName(column: number): string {
  return String.fromCharCode(FIRST_COLUMN_CODE + column);
}

export function cellAddress(row: number, column: number): string {
  return `${columnName(column)}${row + 1}`;
}
