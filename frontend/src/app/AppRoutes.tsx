import { Navigate, Outlet, Route, Routes } from 'react-router';
import { LocaleSwitch } from '../features/locale/components/LocaleSwitch';
import { useLocaleSync } from '../features/locale/hooks/useLocaleSync';
import { LoginPage } from '../pages/login/LoginPage';
import { RegisterPage } from '../pages/register/RegisterPage';
import { SheetsPage } from '../pages/sheets/SheetsPage';
import { StatusPage } from '../pages/status/StatusPage';
import { SessionGate } from './SessionGate';

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route element={<SessionGate allow="user" />}>
          <Route index element={<SheetsPage />} />
        </Route>
        <Route element={<SessionGate allow="guest" />}>
          <Route path="login" element={<LoginPage />} />
          <Route path="register" element={<RegisterPage />} />
        </Route>
        <Route path="status" element={<StatusPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

function Layout() {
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
