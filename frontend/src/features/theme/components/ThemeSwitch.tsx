import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { chooseTheme, currentTheme, subscribeToTheme } from '@features/theme/services/theme';

const SUN =
  'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4';
const MOON = 'M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z';

export function ThemeSwitch() {
  const { t } = useTranslation();
  const isDark = useSyncExternalStore(subscribeToTheme, currentTheme) === 'dark';
  const label = t(isDark ? 'theme.useLight' : 'theme.useDark');

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={() => chooseTheme(isDark ? 'light' : 'dark')}
      className="grid size-9 place-items-center text-quiet hover:text-ink"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        className="size-5 fill-none stroke-current stroke-2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={isDark ? SUN : MOON} />
      </svg>
    </button>
  );
}
