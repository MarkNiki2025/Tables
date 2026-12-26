import { sheetListSchema } from '@gridly/shared/contracts';
import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, type RouteObject } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { AppProviders } from '@app/AppProviders';
import { routes } from '@app/routes/components/routes';
import { reply, replyWithError, replyWithSession } from '@/tests/testServer';

export const signedOut = {
  'POST /api/auth/refresh': () => replyWithError({ code: 'REFRESH_INVALID' }),
};

export const signedIn = {
  'POST /api/auth/refresh': () => replyWithSession(),
  'GET /api/sheets': () => reply(sheetListSchema, []),
};

export function openApp(path: string, appRoutes: RouteObject[] = routes) {
  render(
    <AppProviders>
      <RouterProvider router={createMemoryRouter(appRoutes, { initialEntries: [path] })} />
    </AppProviders>,
  );
  return userEvent.setup();
}
