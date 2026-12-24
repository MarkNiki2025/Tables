import type { SheetSummary } from '@gridly/shared/contracts';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Card } from '@components/Card';
import { Menu } from '@components/Menu';
import { useEditedAt } from '@pages/sheets/hooks/useEditedAt';

interface SheetCardProps {
  sheet: SheetSummary;
  now: number;
  onRename: () => void;
  onDelete: () => void;
}

export function SheetCard({ sheet, now, onRename, onDelete }: SheetCardProps) {
  const { t } = useTranslation();
  const editedAt = useEditedAt(sheet.updatedAt, now);

  return (
    <div className="group relative">
      <Card>
        <div className="flex items-start justify-between gap-2">
          <h2 className="min-h-9 content-center font-bold wrap-anywhere">
            <Link
              to={`/sheets/${sheet.id}`}
              className="text-ink group-hover:text-accent after:absolute after:inset-0 after:rounded-card"
            >
              {sheet.name}
            </Link>
          </h2>
          {sheet.role === 'OWNER' && (
            <div className="relative z-10">
              <Menu
                label={t('sheets.actions', { name: sheet.name })}
                items={[
                  { label: t('sheets.rename'), onSelect: onRename },
                  { label: t('sheets.delete'), danger: true, onSelect: onDelete },
                ]}
              />
            </div>
          )}
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm">
          <time dateTime={sheet.updatedAt} className="text-quiet">
            {t('sheets.edited', { when: editedAt })}
          </time>
          <span className="rounded-full border border-control-line px-2.5 py-0.5">
            {t(`roles.${sheet.role}`)}
          </span>
        </div>
      </Card>
    </div>
  );
}
