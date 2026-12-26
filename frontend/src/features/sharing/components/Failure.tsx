import { useTranslation } from 'react-i18next';
import { errorCodeOf } from '@entities/http';

export function Failure({ error }: { error: Error | null }) {
  const { t } = useTranslation();
  if (!error) return null;
  return (
    <p role="alert" className="text-sm text-error">
      {t(`errors.${errorCodeOf(error)}`)}
    </p>
  );
}
