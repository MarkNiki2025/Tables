import { columnName } from '@gridly/shared/formula';
import type { Locale } from '@gridly/shared/contracts';
import { useTranslation } from 'react-i18next';
import type { CsvSummary } from '@/features/csv/services/parseCsv';
import { displayCell } from '@entities/sheet/cell/displayValue';

interface PreviewTableProps {
  summary: CsvSummary;
  locale: Locale;
}

export function PreviewTable({ summary, locale }: PreviewTableProps) {
  const { t } = useTranslation();
  const columns = Array.from({ length: summary.columnCount }, (_, column) => column);

  return (
    <div className="max-h-96 overflow-auto rounded-lg border border-line bg-surface">
      <table aria-label={t('csv.import.preview')} className="min-w-full border-collapse text-sm">
        <thead>
          <tr>
            <td className="border border-line px-2 py-1" />
            {columns.map((column) => (
              <th key={column} scope="col" className="border border-line px-2 py-1 text-quiet">
                {columnName(column)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {summary.rows.map(({ row, contents }) => (
            <tr key={row}>
              <th scope="row" className="border border-line px-2 py-1 text-quiet">
                {row + 1}
              </th>
              {columns.map((column) => (
                <td
                  key={column}
                  className="max-w-64 truncate border border-line px-2 py-1 whitespace-pre"
                >
                  {displayCell(contents[column] ?? '', undefined, locale)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
