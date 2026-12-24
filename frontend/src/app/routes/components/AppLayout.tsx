import { Outlet } from 'react-router';
import { LocaleSwitch } from '@features/locale/components/LocaleSwitch';
import { useLocaleSync } from '@features/locale/hooks/useLocaleSync';

export function AppLayout() {
  useLocaleSync();

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-line bg-surface px-4 py-2">
        <span className="text-lg font-bold text-accent">
          <span aria-hidden="true">▦ </span>Gridly
        </span>
        <LocaleSwitch />
      </header>
      <Outlet />
    </>
  );
}
