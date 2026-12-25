import { columnName } from '@gridly/shared/formula';

export function cellAddress(row: number, column: number): string {
  return `${columnName(column)}${row + 1}`;
}
