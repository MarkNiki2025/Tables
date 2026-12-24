import { Outlet } from 'react-router';
import { LocaleSwitch } from '../../../features/locale/components/LocaleSwitch';
import { useLocaleSync } from '../../../features/locale/hooks/useLocaleSync';

export function AppLayout() {
  useLocaleSync();

  return (
    <>
      <header>
        <span className="brand">Gridly</span>
        <LocaleSwitch />
      </header>
      <Outlet />
    </>
  );
}
