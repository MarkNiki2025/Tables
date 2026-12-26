import { ACCESS_DAYS, type AccessDays } from '@gridly/shared/contracts';
import { useTranslation } from 'react-i18next';
import { formatDays } from '@features/sharing/services/formats';
import { Select } from '@components/Select';

export function DaysSelect({
  value,
  onChange,
}: {
  value: AccessDays;
  onChange: (days: AccessDays) => void;
}) {
  const { t, i18n } = useTranslation();

  return (
    <Select
      label={t('sharing.days')}
      value={String(value)}
      options={ACCESS_DAYS.map((days) => ({
        value: String(days),
        label: formatDays(days, i18n.language),
      }))}
      onChange={(chosen) => onChange(ACCESS_DAYS.find((days) => String(days) === chosen) ?? value)}
    />
  );
}
