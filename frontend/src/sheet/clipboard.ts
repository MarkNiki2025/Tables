const NEEDS_QUOTES = /[\t"\n\r]/;

function quoted(cell: string): string {
  return NEEDS_QUOTES.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell;
}

export function toTsv(rows: string[][]): string {
  return rows.map((row) => row.map(quoted).join('\t')).join('\n');
}

export function parseTsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let index = 0;
  let quotedCell = false;

  const endCell = () => {
    row.push(cell);
    cell = '';
    quotedCell = false;
  };
  const endRow = () => {
    endCell();
    rows.push(row);
    row = [];
  };

  while (index < text.length) {
    const character = text.charAt(index);
    if (quotedCell) {
      if (character === '"' && text.charAt(index + 1) === '"') {
        cell += '"';
        index += 2;
        continue;
      }
      if (character === '"') quotedCell = false;
      else cell += character;
      index += 1;
      continue;
    }
    if (character === '"' && cell === '') quotedCell = true;
    else if (character === '\t') endCell();
    else if (character === '\r' || character === '\n') {
      endRow();
      if (character === '\r' && text.charAt(index + 1) === '\n') index += 1;
    } else cell += character;
    index += 1;
  }
  if (cell !== '' || row.length > 0) endRow();
  return rows;
}
