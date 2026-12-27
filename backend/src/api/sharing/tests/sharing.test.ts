import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import type { INestApplication } from '@nestjs/common';
import {
  createdLinkSchema,
  joinAnswerSchema,
  sentInvitationSchema,
  sharingSchema,
  sheetContentSchema,
  sheetSummarySchema,
  type GivenRole,
  type SheetRole,
} from '@gridly/shared/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MailService, type MailMessage } from '#internal/mail/mail.service.js';
import { PrismaService } from '#infra/prisma/prisma.service.js';
import { startTestApp } from '#test/app.js';
import { newAccount, readSignedIn, send, type RequestOptions, type SignedIn } from '#test/http.js';
import {
  connect,
  connectGuest,
  createListener,
  disconnectListeners,
  join,
} from '#test/realtime.js';

const PAST = new Date(Date.now() - 1000);

let app: INestApplication;
let prisma: PrismaService;
let url: string;
let owner: SignedIn;
let sheetId: string;
let letters: MailMessage[];

beforeEach(async () => {
  ({ app, url } = await startTestApp());
  prisma = app.get(PrismaService);
  letters = [];
  vi.spyOn(app.get(MailService), 'send').mockImplementation((message) => {
    letters.push(message);
    return Promise.resolve(true);
  });
  owner = await register();
  const created = await call('POST', '/sheets', owner, { name: 'Budget' });
  sheetId = sheetSummarySchema.parse(await created.json()).id;
});

afterEach(async () => {
  disconnectListeners();
  await app.close();
});

async function register(email = newAccount().email): Promise<SignedIn> {
  return readSignedIn(await send(`${url}/auth/register`, 'POST', { body: newAccount({ email }) }));
}

function call(
  method: string,
  path: string,
  visitor?: SignedIn,
  body?: unknown,
  shareToken?: string,
): Promise<Response> {
  const options: RequestOptions = { body };
  if (visitor) options.accessToken = visitor.accessToken;
  if (shareToken) options.shareToken = shareToken;
  return send(`${url}${path}`, method, options);
}

async function addMember(role: SheetRole): Promise<SignedIn> {
  const member = await register();
  await prisma.sheetMember.create({ data: { sheetId, userId: member.user.id, role } });
  return member;
}

async function invite(email: string, role: GivenRole = 'EDITOR'): Promise<string> {
  const response = await call('POST', `/sheets/${sheetId}/invitations`, owner, {
    email,
    role,
    days: 7,
  });
  expect(response.status).toBe(201);
  return letters.at(-1)?.link.split('#')[1] ?? '';
}

async function createLink(): Promise<string> {
  const response = await call('PUT', `/sheets/${sheetId}/link`, owner, { days: 1 });
  return createdLinkSchema.parse(await response.json()).token;
}

const accept = (visitor: SignedIn, token: string) =>
  call('POST', '/invitations/accept', visitor, { token });

const openSheet = (visitor: SignedIn) => call('GET', `/sheets/${sheetId}`, visitor);

const edit = (visitor: SignedIn) =>
  call('POST', `/sheets/${sheetId}/operations`, visitor, {
    operationId: randomUUID(),
    baseVersion: 0,
    addressedAt: 0,
    change: { type: 'SET_CONTENT', cells: [{ row: 0, column: 0, content: 'Rent' }] },
  });

async function expectError(response: Response, status: number, code: string): Promise<void> {
  expect(await response.json()).toMatchObject({ code });
  expect(response.status).toBe(status);
}

describe('sharing routes', () => {
  it('lets only the owner manage access', async () => {
    const editor = await addMember('EDITOR');
    const viewer = await addMember('VIEWER');
    const stranger = await register();
    const shareToken = await createLink();
    await invite('someone@example.com');
    const invitation = await prisma.invitation.findFirstOrThrow({ where: { sheetId } });
    const sheet = `/sheets/${sheetId}`;
    const routes: [string, string, number, unknown?][] = [
      ['GET', `${sheet}/sharing`, 200],
      ['POST', `${sheet}/invitations`, 201, { email: 'x@example.com', role: 'VIEWER', days: 1 }],
      ['DELETE', `${sheet}/invitations/${invitation.id}`, 204],
      ['PATCH', `${sheet}/members/${viewer.user.id}`, 200, { role: 'VIEWER' }],
      ['DELETE', `${sheet}/members/${viewer.user.id}`, 204],
      ['PUT', `${sheet}/link`, 200, { days: 30 }],
      ['DELETE', `${sheet}/link`, 204],
    ];

    for (const [method, path, , body] of routes) {
      await expectError(await call(method, path, editor, body), 403, 'FORBIDDEN');
      await expectError(await call(method, path, viewer, body), 403, 'FORBIDDEN');
      await expectError(await call(method, path, stranger, body), 404, 'NOT_FOUND');
      const asGuest = await call(method, path, undefined, body, shareToken);
      await expectError(asGuest, 401, 'UNAUTHENTICATED');
    }
    for (const [method, path, status, body] of routes) {
      expect((await call(method, path, owner, body)).status, `${method} ${path}`).toBe(status);
    }
  });

  it('protects the owner from losing the role', async () => {
    const path = `/sheets/${sheetId}/members/${owner.user.id}`;

    await expectError(await call('PATCH', path, owner, { role: 'VIEWER' }), 403, 'FORBIDDEN');
    await expectError(await call('DELETE', path, owner), 403, 'FORBIDDEN');
    expect((await openSheet(owner)).status).toBe(200);
  });
});

describe('invitation', () => {
  it('works once and only for the invited email', async () => {
    const invited = await register();
    const other = await register();
    const token = await invite(invited.user.email);

    await expectError(await accept(other, token), 403, 'INVITATION_OTHER_EMAIL');
    const answers = await Promise.all([accept(invited, token), accept(invited, token)]);

    expect(answers.map(({ status }) => status).sort()).toEqual([200, 404]);
    await expectError(await accept(invited, token), 404, 'INVITATION_INVALID');
    expect((await edit(invited)).status).toBe(200);
  });

  it('refuses an accept that waited while the invitation was used up', async () => {
    const invited = await register();
    const token = await invite(invited.user.email);

    const accepted = await prisma.$transaction(async (transaction) => {
      await transaction.invitation.deleteMany({ where: { sheetId } });
      const waiting = accept(invited, token);
      await setTimeout(500);
      return { waiting };
    });

    await expectError(await accepted.waiting, 404, 'INVITATION_INVALID');
    expect((await openSheet(invited)).status).toBe(404);
  });

  it('opens nothing for a new account with the invited email until it is accepted', async () => {
    const { email } = newAccount();
    const token = await invite(email);
    const view = await call('POST', '/invitations/view', undefined, { token });
    const invited = await register(email);

    expect(await view.json()).toEqual({ sheetName: 'Budget', email, role: 'EDITOR' });
    expect((await openSheet(invited)).status).toBe(404);
    expect((await accept(invited, token)).status).toBe(200);
    expect((await openSheet(invited)).status).toBe(200);
  });

  it('stops working when it expires, is cancelled or is sent again', async () => {
    const invited = await register();
    const { email } = invited.user;

    const replaced = await invite(email);
    const cancelled = await invite(email);
    await expectError(await accept(invited, replaced), 404, 'INVITATION_INVALID');

    const { id } = await prisma.invitation.findFirstOrThrow({ where: { sheetId } });
    await call('DELETE', `/sheets/${sheetId}/invitations/${id}`, owner);
    await expectError(await accept(invited, cancelled), 404, 'INVITATION_INVALID');

    const expired = await invite(email);
    await prisma.invitation.updateMany({ where: { sheetId }, data: { expiresAt: PAST } });
    await expectError(await accept(invited, expired), 404, 'INVITATION_INVALID');
    const view = await call('POST', '/invitations/view', undefined, { token: expired });
    await expectError(view, 404, 'INVITATION_INVALID');
    expect((await openSheet(invited)).status).toBe(404);
  });

  it('never lowers a role the person already has', async () => {
    const editor = await register();
    const token = await invite(editor.user.email, 'VIEWER');
    await prisma.sheetMember.create({ data: { sheetId, userId: editor.user.id, role: 'EDITOR' } });

    expect((await accept(editor, token)).status).toBe(200);
    expect((await edit(editor)).status).toBe(200);
  });

  it('tells about members but not about accounts', async () => {
    const member = await addMember('VIEWER');
    const account = await register();
    const inviteTo = (email: string) =>
      call('POST', `/sheets/${sheetId}/invitations`, owner, { email, role: 'VIEWER', days: 7 });

    await expectError(await inviteTo(member.user.email), 409, 'ALREADY_MEMBER');
    await expectError(await inviteTo(owner.user.email), 409, 'ALREADY_MEMBER');
    const known = sentInvitationSchema.parse(await (await inviteTo(account.user.email)).json());
    const unknown = sentInvitationSchema.parse(await (await inviteTo('no@example.com')).json());
    expect(known).toMatchObject({ emailSent: true, invitation: { role: 'VIEWER' } });
    expect(unknown).toMatchObject({ emailSent: true, invitation: { role: 'VIEWER' } });
  });
});

describe('share link', () => {
  it('shows content without an account, but no history and no editing', async () => {
    await edit(owner);
    const token = await createLink();
    const asGuest = (path: string, method = 'GET', body?: unknown) =>
      call(method, path, undefined, body, token);

    const content = await (await asGuest('/shared')).text();
    expect(sheetContentSchema.parse(JSON.parse(content))).toMatchObject({
      id: sheetId,
      role: 'VIEWER',
      version: 1,
    });
    const missed = await (await asGuest('/shared/operations?after=0')).text();
    expect(JSON.parse(missed)).toMatchObject({ version: 1 });
    for (const secret of [owner.user.email, owner.user.name, owner.user.id]) {
      expect(content + missed).not.toContain(secret);
    }
    for (const path of ['', '/versions', '/versions/1', '/operations?after=0', '/sharing']) {
      const refused = await asGuest(`/sheets/${sheetId}${path}`);
      await expectError(refused, 401, 'UNAUTHENTICATED');
    }
    const refusedEdit = await asGuest(`/sheets/${sheetId}/operations`, 'POST', {});
    await expectError(refusedEdit, 401, 'UNAUTHENTICATED');
  });

  it('gives one answer for missing, unknown, replaced, revoked and expired links', async () => {
    const expectInvalid = async (token?: string) => {
      for (const path of ['/shared', '/shared/operations?after=0']) {
        await expectError(
          await call('GET', path, undefined, undefined, token),
          404,
          'LINK_INVALID',
        );
      }
    };
    await expectInvalid();
    await expectInvalid('a'.repeat(43));

    const replaced = await createLink();
    const revoked = await createLink();
    await expectInvalid(replaced);

    await call('DELETE', `/sheets/${sheetId}/link`, owner);
    await expectInvalid(revoked);

    const expired = await createLink();
    await prisma.shareLink.update({ where: { sheetId }, data: { expiresAt: PAST } });
    await expectInvalid(expired);
    const sharing = await call('GET', `/sheets/${sheetId}/sharing`, owner);
    expect(sharingSchema.parse(await sharing.json()).link).toBeNull();
  });
});

describe('open tabs', () => {
  it('tells a member about a new role and closes the sheet for a removed one', async () => {
    const member = await addMember('EDITOR');
    const memberTab = await connect(url, member.accessToken);
    const ownerTab = await connect(url, owner.accessToken);
    await join(memberTab, sheetId);
    await join(ownerTab, sheetId);
    await vi.waitFor(() => expect(ownerTab.presence.at(-1)).toHaveLength(2));
    const path = `/sheets/${sheetId}/members/${member.user.id}`;

    await call('PATCH', path, owner, { role: 'VIEWER' });
    await vi.waitFor(() =>
      expect(memberTab.roles).toEqual([{ role: 'EDITOR' }, { role: 'VIEWER' }]),
    );
    await expectError(await edit(member), 403, 'FORBIDDEN');

    await call('DELETE', path, owner);
    await vi.waitFor(() => expect(memberTab.closed).toEqual([{ code: 'NOT_FOUND' }]));
    await vi.waitFor(() => expect(ownerTab.presence.at(-1)).toHaveLength(1));
    await edit(owner);
    await vi.waitFor(() => expect(ownerTab.operations).toHaveLength(1));
    expect(memberTab.operations).toEqual([]);
    expect(await join(memberTab, sheetId)).toMatchObject({ ok: false });
    expect(ownerTab.roles).toEqual([{ role: 'OWNER' }]);
    expect(ownerTab.closed).toEqual([]);
  });

  it('gives a guest live operations but no presence, and hides the guest from members', async () => {
    const guestTab = await connectGuest(url, await createLink());
    const ownerTab = await connect(url, owner.accessToken);
    expect(joinAnswerSchema.parse(await join(guestTab, sheetId))).toMatchObject({ ok: true });
    guestTab.socket.emit('selection', { from: { row: 0, column: 0 }, to: { row: 0, column: 0 } });
    await join(ownerTab, sheetId);

    await vi.waitFor(() => expect(ownerTab.presence.at(-1)).toHaveLength(1));
    await edit(owner);
    await vi.waitFor(() => expect(guestTab.operations).toHaveLength(1));
    expect(ownerTab.presence.every((people) => people.length === 1)).toBe(true);
    expect(guestTab.presence).toEqual([]);

    const created = await call('POST', '/sheets', owner, { name: 'Private' });
    const other = sheetSummarySchema.parse(await created.json()).id;
    expect(await join(guestTab, other)).toEqual({ ok: false, error: { code: 'NOT_FOUND' } });
  });

  it.each(['DELETE', 'PUT'])('closes guest tabs when the link gets %s', async (method) => {
    const token = await createLink();
    const guestTab = await connectGuest(url, token);
    const ownerTab = await connect(url, owner.accessToken);
    await join(guestTab, sheetId);
    await join(ownerTab, sheetId);

    await call(
      method,
      `/sheets/${sheetId}/link`,
      owner,
      method === 'PUT' ? { days: 1 } : undefined,
    );

    await vi.waitFor(() => expect(guestTab.closed).toEqual([{ code: 'NOT_FOUND' }]));
    await vi.waitFor(() => expect(guestTab.socket.connected).toBe(false));
    expect(ownerTab.closed).toEqual([]);
    const late = createListener(url, { shareToken: token });
    const refusal = await new Promise((resolve) => late.socket.once('connect_error', resolve));
    expect(refusal).toMatchObject({ data: { code: 'LINK_INVALID' } });
  });

  it('disconnects a guest when the link expires', async () => {
    const token = await createLink();
    const expiresAt = new Date(Date.now() + 700);
    await prisma.shareLink.update({ where: { sheetId }, data: { expiresAt } });
    const guestTab = await connectGuest(url, token);

    await vi.waitFor(() => expect(guestTab.socket.connected).toBe(false), 3000);
  });
});
