import { Moon, Sun } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Tooltip } from '@components/Tooltip';
import { chooseTheme, currentTheme, subscribeToTheme } from '@features/theme/services/theme';

export function ThemeSwitch() {
  const { t } = useTranslation();
  const isDark = useSyncExternalStore(subscribeToTheme, currentTheme) === 'dark';
  const label = t(isDark ? 'theme.useLight' : 'theme.useDark');

  return (
    <Tooltip text={label}>
      <button
        type="button"
        aria-label={label}
        onClick={() => chooseTheme(isDark ? 'light' : 'dark')}
        className="grid size-9 place-items-center text-quiet hover:text-ink"
      >
        {isDark ? (
          <Sun aria-hidden="true" className="size-5" />
        ) : (
          <Moon aria-hidden="true" className="size-5" />
        )}
      </button>
    </Tooltip>
  );
}
