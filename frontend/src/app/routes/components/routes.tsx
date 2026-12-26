import { Navigate, type RouteObject } from 'react-router';
import { EditorPage } from '@pages/editor/EditorPage';
import { ImportPage } from '@pages/import/ImportPage';
import { InvitePage } from '@pages/invite/InvitePage';
import { LoginPage } from '@pages/login/LoginPage';
import { RegisterPage } from '@pages/register/RegisterPage';
import { SharedPage } from '@pages/shared/SharedPage';
import { SheetsPage } from '@pages/sheets/SheetsPage';
import { StatusPage } from '@pages/status/StatusPage';
import { AppLayout } from './AppLayout';
import { RouteError } from './RouteError';
import { SessionGate } from './SessionGate';

export const routes: RouteObject[] = [
  {
    Component: AppLayout,
    ErrorBoundary: RouteError,
    children: [
      {
        element: <SessionGate allow="user" />,
        children: [
          { path: '/', Component: SheetsPage },
          { path: '/sheets/:id', Component: EditorPage },
          { path: '/import', Component: ImportPage },
        ],
      },
      {
        element: <SessionGate allow="guest" />,
        children: [
          { path: '/login', Component: LoginPage },
          { path: '/register', Component: RegisterPage },
        ],
      },
      { path: '/invite', Component: InvitePage },
      { path: '/s', Component: SharedPage },
      { path: '/status', Component: StatusPage },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
];
