import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  operationResultSchema,
  presenceSchema,
  sheetSummarySchema,
  type CellContent,
  type OperationResult,
  type Participant,
  type SheetRole,
} from '@gridly/shared/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '#infra/prisma/prisma.service.js';
import { startTestApp } from '#test/app.js';
import { newAccount, readSignedIn, send, type SignedIn } from '#test/http.js';
import {
  connect,
  createListener,
  disconnectListeners,
  join,
  type Listener,
} from '#test/realtime.js';

const NOT_FOUND = { ok: false, error: { code: 'NOT_FOUND' } };

let app: INestApplication;
let prisma: PrismaService;
let url: string;
let owner: SignedIn;
let sheetId: string;

beforeEach(async () => {
  ({ app, url } = await startTestApp());
  prisma = app.get(PrismaService);
  owner = await register('Olena');
  sheetId = await createSheet();
});

afterEach(async () => {
  disconnectListeners();
  await app.close();
});

const a1 = (content: string): CellContent => ({ row: 0, column: 0, content });

const at = (row: number, column: number) => ({ from: { row, column }, to: { row, column } });

async function register(name: string): Promise<SignedIn> {
  return readSignedIn(await send(`${url}/auth/register`, 'POST', { body: newAccount({ name }) }));
}

async function createSheet(): Promise<string> {
  const { accessToken } = owner;
  const response = await send(`${url}/sheets`, 'POST', { accessToken, body: { name: 'Budget' } });
  return sheetSummarySchema.parse(await response.json()).id;
}

async function addMember(role: SheetRole, name = 'Taras'): Promise<SignedIn> {
  const member = await register(name);
  await prisma.sheetMember.create({ data: { sheetId, userId: member.user.id, role } });
  return member;
}

function post(
  { accessToken }: SignedIn,
  baseVersion: number,
  cells: CellContent[],
  operationId: string = randomUUID(),
): Promise<Response> {
  return send(`${url}/sheets/${sheetId}/operations`, 'POST', {
    accessToken,
    body: {
      operationId,
      baseVersion,
      addressedAt: baseVersion,
      change: { type: 'SET_CONTENT', cells },
    },
  });
}

function loseNextCommitAnswer(): void {
  const runTransaction = prisma.$transaction.bind(prisma) as (work: unknown) => Promise<unknown>;
  vi.spyOn(prisma, '$transaction').mockImplementationOnce(async (work: unknown) => {
    await runTransaction(work);
    throw new Error('The answer to the commit was lost');
  });
}

async function edit(...args: Parameters<typeof post>): Promise<OperationResult> {
  const response = await post(...args);
  expect(response.status).toBe(200);
  return operationResultSchema.parse(await response.json());
}

async function listen({ accessToken }: SignedIn, sheet = sheetId): Promise<Listener> {
  const listener = await connect(url, accessToken);
  expect(await join(listener, sheet)).toMatchObject({ ok: true });
  return listener;
}

function signToken(expiresIn: number): Promise<string> {
  const jwt = app.get(JwtService, { strict: false });
  return jwt.signAsync({}, { subject: owner.user.id, expiresIn });
}

const versionsOf = ({ operations }: Listener) => operations.map(({ version }) => version);

const latestPresence = ({ presence }: Listener): Participant[] =>
  presenceSchema.parse(presence.at(-1) ?? []);

const namesOf = (listener: Listener) => latestPresence(listener).map(({ name }) => name);

describe('connecting', () => {
  it('refuses a socket without a valid access token', async () => {
    const attempts = [{}, { token: 'not-a-token' }, { token: await signToken(-1) }];

    for (const auth of attempts) {
      const { socket } = createListener(url, auth);
      const refusal = await new Promise<Error>((resolve, reject) => {
        socket.once('connect_error', resolve);
        socket.once('connect', () => reject(new Error('The socket was accepted')));
      });
      expect(refusal).toMatchObject({ data: { code: 'UNAUTHENTICATED' } });
    }
  });

  it('closes a socket when its token expires', async () => {
    const { socket } = await connect(url, await signToken(2));
    const reason = await new Promise((resolve) => socket.once('disconnect', resolve));

    expect(reason).toBe('io server disconnect');
  });

  it('closes a socket that sends more than 10 KB', async () => {
    const { socket } = await listen(owner);
    const closed = new Promise((resolve) => socket.once('disconnect', resolve));

    socket.emit('join', { sheetId: 'x'.repeat(11 * 1024) }, () => undefined);

    await closed;
  });
});

describe('joining', () => {
  it.each(['OWNER', 'EDITOR', 'VIEWER'] as const)('lets %s join', async (role) => {
    await edit(owner, 0, [a1('Rent')]);
    const member = role === 'OWNER' ? owner : await addMember(role);

    const answer = await join(await connect(url, member.accessToken), sheetId);

    expect(answer).toMatchObject({ ok: true, version: 1 });
  });

  it('hides the sheet from a non-member and sends them nothing', async () => {
    const stranger = await connect(url, (await register('Ivan')).accessToken);
    const member = await listen(owner);

    expect(await join(stranger, sheetId)).toEqual(NOT_FOUND);
    stranger.socket.emit('selection', at(0, 0));
    await edit(owner, 0, [a1('Rent')]);

    await vi.waitFor(() => expect(versionsOf(member)).toEqual([1]));
    expect(stranger).toMatchObject({ operations: [], presence: [] });
    expect(namesOf(member)).toEqual(['Olena']);
  });

  it('answers an invalid request with an error', async () => {
    const answer = await join(await connect(url, owner.accessToken), 'not-a-uuid');

    expect(answer).toMatchObject({ ok: false, error: { code: 'VALIDATION_FAILED' } });
  });

  it('misses no operation that is committed while clients join', async () => {
    const sockets = await Promise.all(
      Array.from({ length: 30 }, () => connect(url, owner.accessToken)),
    );
    const edits = (async () => {
      for (let version = 0; version < 15; version++) {
        await edit(owner, version, [a1(String(version))]);
      }
    })();
    const joined: { listener: Listener; version: number }[] = [];
    for (const listener of sockets) {
      const answer = await join(listener, sheetId);
      if (!answer.ok) throw new Error('A member could not join');
      joined.push({ listener, version: answer.version });
    }
    await edits;

    await vi.waitFor(() => {
      for (const { listener, version } of joined) {
        const later = versionsOf(listener).filter((received) => received > version);
        expect(later).toEqual(Array.from({ length: 15 - version }, (_, i) => version + 1 + i));
      }
    });
  });
});

describe('joining during a commit', () => {
  it('sends an operation committed right after the version was read', async () => {
    const listener = await connect(url, owner.accessToken);
    const members = prisma.sheetMember;
    const findMember = members.findUnique.bind(members);
    let hasEdited = false;
    const spy = vi.spyOn(members, 'findUnique').mockImplementation(((
      query: Parameters<typeof findMember>[0],
    ) =>
      findMember(query).then(async (member) => {
        if (query.select?.sheet && !hasEdited) {
          hasEdited = true;
          await edit(owner, 0, [a1('Rent')]);
        }
        return member;
      })) as never);

    const answer = await join(listener, sheetId);
    spy.mockRestore();

    expect(hasEdited).toBe(true);
    expect(answer).toMatchObject({ ok: true, version: 0 });
    await vi.waitFor(() => expect(versionsOf(listener)).toEqual([1]));
  });
});

describe('sending operations', () => {
  it('sends saved operations to everyone in order', async () => {
    const taras = await addMember('EDITOR');
    const listeners = [await listen(owner), await listen(await addMember('VIEWER', 'Ivan'))];
    const savedOnArrival: Promise<boolean>[] = [];
    listeners[0]?.socket.on('operation', ({ version }) => {
      const saved = prisma.operation.findFirst({ where: { sheetId, version } });
      savedOnArrival.push(saved.then((operation) => operation !== null));
    });

    for (let version = 0; version < 5; version++) {
      await edit(taras, version, [a1(String(version))]);
    }

    for (const listener of listeners) {
      await vi.waitFor(() => expect(versionsOf(listener)).toEqual([1, 2, 3, 4, 5]));
    }
    expect(await Promise.all(savedOnArrival)).toEqual([true, true, true, true, true]);
  });

  it('sends only accepted cells, and nothing for rejected edits', async () => {
    const taras = await addMember('EDITOR');
    const listener = await listen(owner);
    const [first, partial] = [randomUUID(), randomUUID()];
    const b1 = { row: 0, column: 1, content: 'B' };

    await edit(owner, 0, [a1('500')], first);
    await edit(taras, 0, [a1('700')]);
    await edit(taras, 0, [a1('700'), b1], partial);

    await vi.waitFor(() => expect(versionsOf(listener)).toContain(2));
    expect(listener.operations).toEqual([
      { version: 1, operationId: first, change: { type: 'SET_CONTENT', cells: [a1('500')] } },
      { version: 2, operationId: partial, change: { type: 'SET_CONTENT', cells: [b1] } },
    ]);
  });

  it('sends an applied structure change to everyone and a refused one to nobody', async () => {
    const listener = await listen(owner);
    await edit(owner, 0, [{ row: 0, column: 25, content: 'last' }]);
    const operationId = randomUUID();
    const restructure = (body: object) =>
      send(`${url}/sheets/${sheetId}/operations`, 'POST', {
        accessToken: owner.accessToken,
        body: { baseVersion: 1, addressedAt: 1, ...body },
      });
    const change = { type: 'DELETE_ROWS', at: 4, count: 2 };

    await restructure({
      operationId: randomUUID(),
      change: { type: 'INSERT_COLUMNS', at: 0, count: 1 },
    });
    await restructure({ operationId, change });

    await vi.waitFor(() => expect(listener.operations).toHaveLength(2));
    expect(listener.operations[1]).toEqual({ version: 2, operationId, change });
  });

  it('sends a saved operation on the retry when the answer to its commit was lost', async () => {
    const listener = await listen(owner);
    const operationId = randomUUID();
    const cells = [{ row: 2499, column: 0, content: 'Rent' }];
    const readSheet = () =>
      prisma.sheet.findUniqueOrThrow({
        where: { id: sheetId },
        select: { version: true, rowCount: true },
      });
    loseNextCommitAnswer();

    const lost = await post(owner, 0, cells, operationId);
    expect(lost.status).toBe(500);
    expect(await readSheet()).toEqual({ version: 1, rowCount: 3000 });
    expect(listener.operations).toEqual([]);

    expect(await edit(owner, 0, cells, operationId)).toEqual({ version: 1, rejected: [] });
    await vi.waitFor(() =>
      expect(listener.operations).toEqual([
        { version: 1, operationId, change: { type: 'SET_CONTENT', cells } },
      ]),
    );
    expect(await readSheet()).toEqual({ version: 1, rowCount: 3000 });
  });

  it('sends the stored cells when a partly rejected edit is repeated', async () => {
    const taras = await addMember('EDITOR');
    const operationId = randomUUID();
    const b1 = { row: 0, column: 1, content: 'B' };
    await edit(owner, 0, [a1('500')]);
    await edit(taras, 0, [a1('700'), b1], operationId);
    await edit(owner, 2, [a1('900')]);
    const listener = await listen(owner);

    await edit(taras, 0, [a1('700'), b1], operationId);

    await vi.waitFor(() =>
      expect(listener.operations).toEqual([
        { version: 2, operationId, change: { type: 'SET_CONTENT', cells: [b1] } },
      ]),
    );
  });

  it('sends nothing when an operation id is reused', async () => {
    const taras = await addMember('EDITOR');
    const operationId = randomUUID();
    await edit(owner, 0, [a1('500')], operationId);
    const listener = await listen(owner);

    expect((await post(taras, 0, [a1('500')], operationId)).status).toBe(400);
    expect((await post(owner, 0, [a1('700')], operationId)).status).toBe(400);
    await edit(owner, 1, [a1('900')]);

    await vi.waitFor(() => expect(versionsOf(listener)).toContain(2));
    expect(versionsOf(listener)).toEqual([2]);
  });

  it('sends nothing to a socket that moved to another sheet', async () => {
    const listener = await listen(owner);
    const staying = await listen(owner);
    await join(listener, await createSheet());

    await edit(owner, 0, [a1('Rent')]);

    await vi.waitFor(() => expect(versionsOf(staying)).toEqual([1]));
    expect(listener.operations).toEqual([]);
    await vi.waitFor(() => expect(latestPresence(staying)).toHaveLength(1));
  });

  it('closes the room of a deleted sheet', async () => {
    const listener = await listen(owner);
    const elsewhere = await listen(owner, await createSheet());

    await send(`${url}/sheets/${sheetId}`, 'DELETE', { accessToken: owner.accessToken });

    await vi.waitFor(() => expect(listener.closed).toEqual([{ code: 'NOT_FOUND' }]));
    expect(await join(listener, sheetId)).toEqual(NOT_FOUND);
    expect(elsewhere.closed).toEqual([]);
  });
});

describe('presence', () => {
  it('shows names and selections until a person leaves', async () => {
    const watcher = await listen(owner);
    const guest = await listen(await addMember('VIEWER'));
    const elsewhere = await listen(owner, await createSheet());

    guest.socket.emit('selection', at(2499, 2));

    await vi.waitFor(() =>
      expect(latestPresence(watcher)).toEqual([
        expect.objectContaining({ name: 'Olena', color: 0, selection: null }),
        expect.objectContaining({ name: 'Taras', color: 1, selection: at(2499, 2) }),
      ]),
    );
    guest.socket.disconnect();
    await vi.waitFor(() => expect(namesOf(watcher)).toEqual(['Olena']));
    expect(elsewhere.presence).toHaveLength(1);
  });

  it('gives all tabs of a user one colour and reuses a free one', async () => {
    const watcher = await listen(owner);
    const guest = await listen(await addMember('VIEWER'));
    await listen(owner);
    const colors = () => latestPresence(watcher).map(({ name, color }) => [name, color]);

    await vi.waitFor(() =>
      expect(colors()).toEqual([
        ['Olena', 0],
        ['Taras', 1],
        ['Olena', 0],
      ]),
    );
    guest.socket.disconnect();
    await vi.waitFor(() => expect(namesOf(watcher)).toHaveLength(2));
    await listen(await addMember('VIEWER', 'Ivan'));

    await vi.waitFor(() => expect(colors()).toContainEqual(['Ivan', 1]));
  });

  it('ignores an invalid selection', async () => {
    const watcher = await listen(owner);

    watcher.socket.emit('selection', { ...at(5, 5), to: { row: 1, column: 1 } });
    watcher.socket.emit('selection', at(3, 3));

    await vi.waitFor(() => expect(latestPresence(watcher)[0]?.selection).toEqual(at(3, 3)));
    expect(watcher.presence.flat().map(({ selection }) => selection)).not.toContainEqual(
      expect.objectContaining({ from: { row: 5, column: 5 } }),
    );
  });

  it('sends the list at most 10 times a second and ends with the last selection', async () => {
    const watcher = await listen(owner);
    const before = watcher.presence.length;
    const startedAt = Date.now();

    for (let row = 0; row < 300; row++) {
      watcher.socket.emit('selection', at(row, 0));
      if (row % 10 === 0) await new Promise((resolve) => setTimeout(resolve, 10));
    }

    await vi.waitFor(() => expect(latestPresence(watcher)[0]?.selection).toEqual(at(299, 0)));
    const allowed = Math.ceil((Date.now() - startedAt) / 100) + 1;
    expect(watcher.presence.length - before).toBeLessThanOrEqual(allowed);
  });
});
