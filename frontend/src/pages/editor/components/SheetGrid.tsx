import { COLUMN_COUNT } from '@gridly/shared/document';
import { columnName } from '@/sheet/address';
import type { OpenSheet } from '@/sheet/openSheet';
import { SheetCell } from './SheetCell';

interface SheetGridProps {
  sheet: OpenSheet;
  rowCount: number;
  editable: boolean;
  label: string;
}

const columns = Array.from({ length: COLUMN_COUNT }, (_, column) => column);

export function SheetGrid({ sheet, rowCount, editable, label }: SheetGridProps) {
  const rows = Array.from({ length: rowCount }, (_, row) => row);

  return (
    <div data-grid-viewport className="overflow-auto rounded-lg border border-line bg-surface">
      <table aria-label={label} className="border-separate border-spacing-0 text-sm">
        <thead>
          <tr>
            <td className="sticky left-0 z-10 w-12 min-w-12 border-r border-b border-line bg-canvas" />
            {columns.map((column) => (
              <th
                key={column}
                scope="col"
                className="border-r border-b border-line bg-canvas px-2 py-1 font-semibold text-quiet"
              >
                {columnName(column)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row}>
              <th
                scope="row"
                className="sticky left-0 z-10 w-12 min-w-12 border-r border-b border-line bg-canvas px-2 font-semibold text-quiet"
              >
                {row + 1}
              </th>
              {columns.map((column) => (
                <SheetCell
                  key={column}
                  sheet={sheet}
                  row={row}
                  column={column}
                  editable={editable}
                />
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
