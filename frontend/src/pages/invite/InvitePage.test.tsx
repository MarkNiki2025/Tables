import {
  invitationViewSchema,
  sheetContentSchema,
  acceptedInvitationSchema,
} from '@gridly/shared/contracts';
import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { openApp, signedIn, signedOut } from '@/tests/testApp';
import { olena, reply, replyWithSession, stubServer, taras } from '@/tests/testServer';

const token = 'a'.repeat(43);
const sheetId = '0b7f3a52-1c1d-4f0e-9d55-7a1f0c2e4b01';
const invitedTo = (email: string) => () =>
  reply(invitationViewSchema, { sheetName: 'Бюджет', email, role: 'EDITOR' });

describe('invitation page', () => {
  it('returns to the invitation after registration and joins the sheet', async () => {
    const server = stubServer({
      ...signedOut,
      'POST /api/invitations/view': invitedTo(olena.email),
      'POST /api/auth/register': () => replyWithSession({}, 201),
      'POST /api/invitations/accept': () => reply(acceptedInvitationSchema, { sheetId }),
      [`GET /api/sheets/${sheetId}`]: () =>
        reply(sheetContentSchema, {
          id: sheetId,
          name: 'Бюджет',
          role: 'EDITOR',
          version: 0,
          rowCount: 1000,
          cells: [],
        }),
    });
    const user = openApp(`/invite#${token}`);

    await user.click(await screen.findByRole('link', { name: 'Створити обліковий запис' }));
    expect(screen.getByLabelText<HTMLInputElement>('Електронна пошта').value).toBe(olena.email);
    await user.type(screen.getByLabelText('Ім’я'), olena.name);
    await user.type(screen.getByLabelText('Пароль'), 'long enough password');
    await user.click(screen.getByRole('button', { name: 'Створити обліковий запис' }));
    await user.click(await screen.findByRole('button', { name: 'Приєднатися' }));

    await waitFor(() => expect(server.count(`GET /api/sheets/${sheetId}`)).toBe(1));
    expect(server.last('POST /api/invitations/accept')?.body).toEqual({ token });
  });

  it('says which address was invited when another one is signed in', async () => {
    stubServer({ ...signedIn, 'POST /api/invitations/view': invitedTo(taras.email) });
    openApp(`/invite#${token}`);

    expect((await screen.findByRole('alert')).textContent).toContain(taras.email);
    expect(screen.getByRole('button', { name: 'Вийти' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Приєднатися' })).toBeNull();
  });
});
