export const keyOf = (row: number, column: number) => `${row}:${column}`;

export function addressOf(key: string) {
  const [row = 0, column = 0] = key.split(':').map(Number);
  return { row, column };
}
