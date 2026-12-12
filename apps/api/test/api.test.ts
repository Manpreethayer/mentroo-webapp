import { randomUUID } from 'node:crypto';
import type { AuthUser } from '@mentroo/auth';
import { boardMembers, boards, bookNotebooks, books, createDb, eq, sessions } from '@mentroo/db';
import { testDatabase } from '@mentroo/db/testing';
import { LIMITS, LIVE, NOTEBOOK } from '@mentroo/shared';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { buildApp } from '../src/app';
import { endAbandonedSessions, eraseOldBoards } from '../src/cleanup';
import { loadConfig } from '../src/config';
import { createInvites } from '../src/invite';
import { createBoardMedia } from '../src/media';
import type { Sfu } from '../src/sfu';
import { stunOnly } from '../src/turn';

const pg = await testDatabase('api');

describe.skipIf(!pg)('api', async () => {
  const config = loadConfig({ NODE_ENV: 'test', DATABASE_URL: pg?.url });
  const { db, ping, close } = createDb(pg?.url ?? '', { max: 4 });
  const redis = new Redis('redis://127.0.0.1:6380/9');
  const invites = createInvites('a-secret-for-tests-only');
  const erased: string[] = [];
  const signInsDeleted: string[] = [];
  const pulled: unknown[] = [];
  let failStorageFor = '';
  /** What "arrived" in storage, by key: a fake upload. */
  const uploaded = new Map<string, Buffer>();
  const storage = {
    put: async () => {},
    uploadUrl: async (_b: string, key: string) => ({
      url: `http://files.test/${key}?put`,
      headers: { 'content-type': 'application/pdf' },
    }),
    peek: async (_b: string, key: string, first: number) => {
      const body = uploaded.get(key);
      return body ? { bytes: body.length, head: body.subarray(0, first) } : null;
    },
    delete: async (_b: string, key: string) => {
      uploaded.delete(key);
    },
    signedUrl: async () => 'http://files.test/x',
    deletePrefix: async (_bucket: string, prefix: string) => {
      if (failStorageFor && prefix.includes(failStorageFor)) throw new Error('storage down');
      erased.push(prefix);
    },
  };
  const sfu = {
    pull: async (_: string, tracks: { sessionId: string; trackName: string }[]) => {
      pulled.push(tracks);
      return { offer: null, tracks: tracks.map((t, i) => ({ ...t, mid: String(i), error: null })) };
    },
  } as unknown as Sfu;
  const media = createBoardMedia(sfu, redis);
  const app = await buildApp({
    config,
    db,
    dbPing: ping,
    redis,
    // "account:<id>" or "guest:<id>"
    verifyToken: async (token): Promise<AuthUser> => {
      const [kind, id] = token.split(':');
      return {
        id: id as string,
        email: null,
        role: 'authenticated',
        isAnonymous: kind === 'guest',
      };
    },
    invites,
    storage,
    turn: stunOnly,
    media,
    deleteSignIn: async (id) => {
      signInsDeleted.push(id);
    },
  });
  const deps = { db, redis, storage, config };

  const as =
    (token: string) =>
    async (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) => {
      const res = await app.inject({
        method,
        url: `/v1${url}`,
        headers: { authorization: `Bearer ${token}` },
        ...(payload && { payload }),
      });
      return { status: res.statusCode, body: res.json() };
    };
  const account = () => as(`account:${randomUUID()}`);

  async function boardWithGuest() {
    const ownerId = randomUUID();
    const guestId = randomUUID();
    const owner = as(`account:${ownerId}`);
    const guest = as(`guest:${guestId}`);
    const { body: board } = await owner('POST', '/boards', { title: 'Maths' });
    const token = invites.token(board.id, 1);
    expect((await guest('POST', `/boards/${board.id}/join`, { token })).status).toBe(200);
    return { owner, guest, ownerId, guestId, id: board.id as string, token };
  }

  beforeAll(() => redis.flushdb());
  beforeEach(() => {
    erased.length = 0;
    failStorageFor = '';
  });
  afterAll(async () => {
    await app.close();
    redis.disconnect();
    await close();
    await pg?.drop();
  });

  it('keeps everyone out of what isn’t theirs, on every route', async () => {
    const { owner, guest, guestId, ownerId, id, token } = await boardWithGuest();
    const outsider = account();
    const { body: session } = await owner('POST', `/boards/${id}/sessions`);
    expect(session.id).toBeTruthy();
    const fileId = randomUUID();
    const sessionId = session.id as string;

    // Someone who isn't on the board: every board, recording, file and call route answers
    // "not found", so it doesn't even reveal that the board exists.
    const notFound: [Parameters<typeof outsider>[0], string, object?][] = [
      ['GET', `/boards/${id}`],
      ['PATCH', `/boards/${id}`, { title: 'Mine now' }],
      ['DELETE', `/boards/${id}`],
      ['POST', `/boards/${id}/restore`],
      ['DELETE', `/boards/${id}/forever`],
      ['POST', `/boards/${id}/save`, { title: 'Mine now' }],
      ['PATCH', `/boards/${id}/settings`, { everyoneCanDraw: false }],
      ['POST', `/boards/${id}/invite/reset`],
      ['POST', `/boards/${id}/people/${guestId}/mute`],
      ['DELETE', `/boards/${id}/members/${guestId}`],
      ['GET', `/boards/${id}/sessions`],
      ['POST', `/boards/${id}/sessions`],
      ['POST', `/sessions/${sessionId}/end`],
      ['GET', `/sessions/${sessionId}/replay`],
      ['GET', `/sessions/${sessionId}/updates`],
      ['GET', `/boards/${id}/files/${fileId}`],
      ['POST', `/boards/${id}/media/session`],
    ];
    for (const [method, url, body] of notFound) {
      const res = await outsider(method, url, body);
      expect({ method, url, status: res.status }).toEqual({ method, url, status: 404 });
    }
    // A made-up invite gets nobody in.
    expect((await outsider('POST', `/boards/${id}/join`, { token: `${token}x` })).status).not.toBe(
      200,
    );

    // On the board but not its host: the host's controls are refused.
    const hostOnly: [Parameters<typeof guest>[0], string, object?][] = [
      ['PATCH', `/boards/${id}/settings`, { everyoneCanDraw: false }],
      ['POST', `/boards/${id}/invite/reset`],
      ['POST', `/boards/${id}/people/${ownerId}/mute`],
      ['DELETE', `/boards/${id}/members/${ownerId}`],
      ['POST', `/boards/${id}/sessions`],
    ];
    for (const [method, url, body] of hostOnly) {
      const res = await guest(method, url, body);
      expect({ method, url, ok: res.status < 300 }).toEqual({ method, url, ok: false });
    }
    // The invite isn't shown to anyone but the host.
    expect((await guest('GET', `/boards/${id}`)).body.inviteUrl).toBeNull();

    // A reset link shuts out its old copies.
    expect((await owner('POST', `/boards/${id}/invite/reset`)).status).toBe(200);
    expect((await account()('POST', `/boards/${id}/join`, { token })).status).not.toBe(200);

    // Nothing above changed the board.
    const { body: after } = await owner('GET', `/boards/${id}`);
    expect(after).toMatchObject({ title: 'Maths', everyoneCanDraw: true });
  });

  it('shuts a deleted board for everyone, and restores it', async () => {
    const { owner, guest, id, token } = await boardWithGuest();
    const { body: session } = await owner('POST', `/boards/${id}/sessions`);
    expect((await owner('DELETE', `/boards/${id}`)).status).toBe(200);

    expect((await guest('GET', `/boards/${id}`)).status).toBe(404);
    expect((await owner('GET', `/boards/${id}`)).status).toBe(404);
    expect((await guest('GET', `/sessions/${session.id}/replay`)).status).toBe(404);
    const newcomer = as(`guest:${randomUUID()}`);
    expect((await newcomer('POST', `/boards/${id}/join`, { token })).status).toBe(404);
    const [row] = await db.select().from(sessions).where(eq(sessions.id, session.id));
    expect(row?.endedAt).not.toBeNull();

    await owner('POST', `/boards/${id}/restore`);
    expect((await guest('GET', `/boards/${id}`)).status).toBe(200);
  });

  it('only erases a board its owner has already deleted', async () => {
    const { owner, guest, id } = await boardWithGuest();
    expect((await owner('DELETE', `/boards/${id}/forever`)).status).toBe(404);
    await owner('DELETE', `/boards/${id}`);
    expect((await account()('DELETE', `/boards/${id}/forever`)).status).toBe(404);
    expect((await guest('DELETE', `/boards/${id}/forever`)).status).toBe(401);
    expect((await owner('DELETE', `/boards/${id}/forever`)).status).toBe(200);
    expect(erased).toEqual([`boards/${id}/`, `boards/${id}/`]);
    expect((await owner('POST', `/boards/${id}/restore`)).status).toBe(404);
  });

  it('lists your boards, shared ones and deleted ones apart', async () => {
    const { owner, guestId, id } = await boardWithGuest();
    const { body: other } = await owner('POST', '/boards', { title: '100% plan' });
    const friend = as(`account:${guestId}`);
    const ids = (r: { body: { items: { id: string }[] } }) => r.body.items.map((b) => b.id);
    expect(ids(await owner('GET', '/boards')).sort()).toEqual([id, other.id].sort());
    expect(ids(await owner('GET', '/boards?q=%25'))).toEqual([other.id]);
    expect(ids(await friend('GET', '/boards'))).toEqual([]);
    expect(ids(await friend('GET', '/boards?scope=shared'))).toEqual([id]);

    // Leaving takes it off your list; the owner can't leave their own.
    expect((await friend('DELETE', `/boards/${id}/members/${guestId}`)).status).toBe(200);
    expect(ids(await friend('GET', '/boards?scope=shared'))).toEqual([]);
    await owner('DELETE', `/boards/${id}`);
    expect(ids(await owner('GET', '/boards?scope=deleted'))).toEqual([id]);
  });

  it('limits each person, not everyone behind one address', async () => {
    const busy = as(`guest:${randomUUID()}`);
    const statuses = [];
    for (let i = 0; i < 11; i++) statuses.push((await busy('POST', '/boards/quick', {})).status);
    expect(statuses.slice(0, 10).every((s) => s === 200)).toBe(true);
    expect(statuses[10]).toBe(429);
    const neighbour = as(`guest:${randomUUID()}`);
    expect((await neighbour('POST', '/boards/quick', {})).status).toBe(200);
  });

  it('gives you the call even when someone in it has just left', async () => {
    const { guest, guestId, ownerId, id } = await boardWithGuest();
    await media.register('mine', { boardId: id, userId: guestId });
    await media.register('host', { boardId: id, userId: ownerId });
    await media.register('stranger', { boardId: randomUUID(), userId: randomUUID() });
    const want = (remoteSessionId: string) => ({ remoteSessionId, trackName: 'audio' });
    const res = await guest('POST', `/boards/${id}/media/pull`, {
      sessionId: 'mine',
      tracks: [want('host'), want('stranger'), want('left')],
    });
    expect(res.status).toBe(200);
    expect(pulled.at(-1)).toEqual([{ sessionId: 'host', trackName: 'audio' }]);
    expect(
      Object.fromEntries(
        res.body.tracks.map((t: { remoteSessionId: string; error: string | null }) => [
          t.remoteSessionId,
          t.error,
        ]),
      ),
    ).toEqual({ host: null, stranger: 'gone', left: 'gone' });
  });

  it('ends sessions nobody is on, but not live ones or after Redis was emptied', async () => {
    const quiet = await boardWithGuest();
    const live = await boardWithGuest();
    const { body: a } = await quiet.owner('POST', `/boards/${quiet.id}/sessions`);
    const { body: b } = await live.owner('POST', `/boards/${live.id}/sessions`);
    const later = Date.now() + LIVE.idleSeconds * 1000 + 60_000;
    await redis.set(LIVE.key(b.id), 1);

    await redis.del(LIVE.sinceKey);
    expect(await endAbandonedSessions(deps, later)).toBe(0);
    await redis.set(LIVE.sinceKey, later - 1000);
    expect(await endAbandonedSessions(deps, later)).toBe(0);

    await redis.set(LIVE.sinceKey, 1);
    await endAbandonedSessions(deps, later);
    const ended = async (id: string) =>
      (await db.select().from(sessions).where(eq(sessions.id, id)))[0]?.endedAt;
    expect(await ended(a.id)).toBeTruthy();
    expect(await ended(b.id)).toBeNull();
  });

  it('erases old deleted boards, even if one of them fails', async () => {
    const recent = await boardWithGuest();
    const old = await boardWithGuest();
    const stuck = await boardWithGuest();
    for (const b of [recent, old, stuck]) await b.owner('DELETE', `/boards/${b.id}`);
    const longAgo = new Date(Date.now() - 31 * 24 * 3600 * 1000);
    for (const b of [old, stuck])
      await db.update(boards).set({ archivedAt: longAgo }).where(eq(boards.id, b.id));
    failStorageFor = stuck.id;
    await eraseOldBoards(deps);
    const left = (await db.select({ id: boards.id }).from(boards)).map((b) => b.id);
    expect(left).toContain(recent.id);
    expect(left).toContain(stuck.id);
    expect(left).not.toContain(old.id);
  });

  it('deletes an account: sign-in, boards and memberships', async () => {
    const mine = await boardWithGuest();
    const theirs = await boardWithGuest();
    await mine.owner('POST', `/boards/${theirs.id}/join`, { token: theirs.token });
    expect((await mine.owner('DELETE', '/me')).status).toBe(200);
    expect(signInsDeleted).toContain(mine.ownerId);
    expect((await mine.guest('GET', `/boards/${mine.id}`)).status).toBe(404);
    const left = await db.select().from(boardMembers).where(eq(boardMembers.boardId, theirs.id));
    expect(left.map((m) => m.userId)).not.toContain(mine.ownerId);
    await eraseOldBoards(deps);
    expect(await db.select().from(boards).where(eq(boards.id, mine.id))).toEqual([]);
    expect((await theirs.guest('GET', `/boards/${theirs.id}`)).status).toBe(200);
  });

  /** A book in someone's library, uploaded and checked. */
  async function bookOf(
    owner: ReturnType<typeof as>,
    name = 'Physics',
    pdf = Buffer.from('%PDF-1.7 a book'),
  ) {
    const { body: up } = await owner('POST', '/books', { name, bytes: pdf.length, pages: 12 });
    uploaded.set(new URL(up.uploadUrl).pathname.slice(1), pdf);
    expect((await owner('POST', `/books/${up.book.id}/ready`)).status).toBe(200);
    return up.book.id as string;
  }

  it('keeps books in your library: straight to storage, then checked', async () => {
    const me = account();
    const pdf = Buffer.from('%PDF-1.7 a small book');
    const body = { name: 'Physics', bytes: pdf.length, pages: 12 };

    // A library needs an account.
    expect((await as(`guest:${randomUUID()}`)('POST', '/books', body)).body.error).toBe(
      'sign_in_required',
    );

    const { status, body: up } = await me('POST', '/books', body);
    expect(status).toBe(200);
    const ready = `/books/${up.book.id}/ready`;
    // Nothing arrived yet, and it isn't listed or readable until it's checked.
    expect((await me('POST', ready)).status).toBe(409);
    expect((await me('GET', '/books')).body).toEqual([]);
    expect((await me('GET', `/books/${up.book.id}`)).status).toBe(404);

    uploaded.set(new URL(up.uploadUrl).pathname.slice(1), pdf);
    expect((await me('POST', ready)).body).toMatchObject({ name: 'Physics', mine: true });
    expect((await me('GET', '/books')).body).toMatchObject([{ id: up.book.id, progress: null }]);
    expect((await me('GET', `/books/${up.book.id}`)).body.url).toBeTruthy();

    // Not a PDF: refused, and removed.
    const { body: fake } = await me('POST', '/books', body);
    const fakeKey = new URL(fake.uploadUrl).pathname.slice(1);
    uploaded.set(fakeKey, Buffer.from('<html>not a pdf</html>'));
    expect((await me('POST', `/books/${fake.book.id}/ready`)).status).toBe(415);
    expect(uploaded.has(fakeKey)).toBe(false);

    // Too big: refused before any upload.
    expect((await me('POST', '/books', { ...body, bytes: LIMITS.documentBytes + 1 })).status).toBe(
      400,
    );

    // Someone else can't read, rename or delete it.
    const other = account();
    expect((await other('GET', `/books/${up.book.id}`)).status).toBe(404);
    expect((await other('DELETE', `/books/${up.book.id}`)).status).toBe(404);
    expect((await me('PATCH', `/books/${up.book.id}`, { name: 'Physics II' })).status).toBe(200);
    expect((await me('GET', '/books')).body[0].name).toBe('Physics II');

    expect((await me('DELETE', `/books/${up.book.id}`)).status).toBe(200);
    expect((await me('GET', '/books')).body).toEqual([]);
  });

  it('reads a book together in its own room, not on a drawing board', async () => {
    const ownerId = randomUUID();
    const owner = as(`account:${ownerId}`);
    const bookId = await bookOf(owner, 'Chemistry');
    const { body: first } = await owner('POST', `/books/${bookId}/room`);
    // One room per book: asking again gives the same one.
    expect((await owner('POST', `/books/${bookId}/room`)).body.roomId).toBe(first.roomId);
    const roomId = first.roomId as string;
    const room = (await owner('GET', `/boards/${roomId}`)).body;
    expect(room).toMatchObject({ kind: 'reading', bookId, title: 'Chemistry' });
    // It isn't a drawing board: not on the Boards pages.
    expect((await owner('GET', '/boards')).body.items).toEqual([]);

    // Someone with the room's link reads the book with you; a stranger can't.
    const guestId = randomUUID();
    const guest = as(`guest:${guestId}`);
    expect((await guest('GET', `/books/${bookId}`)).status).toBe(404);
    await guest('POST', `/boards/${roomId}/join`, { token: invites.token(roomId, 1) });
    expect((await guest('GET', `/books/${bookId}`)).body.book).toMatchObject({ mine: false });
    expect((await account()('GET', `/books/${bookId}`)).status).toBe(404);
    expect((await guest('GET', '/books/shared')).body).toMatchObject([
      { roomId, book: { id: bookId } },
    ]);
    expect((await guest('GET', '/recents')).body).toMatchObject([
      { kind: 'book', title: 'Chemistry', href: `/b/${roomId}` },
    ]);

    // Removed from the room: no longer.
    expect((await owner('DELETE', `/boards/${roomId}/members/${guestId}`)).status).toBe(200);
    expect((await guest('GET', `/books/${bookId}`)).status).toBe(404);

    // Deleting the book closes its room for good.
    expect((await owner('DELETE', `/books/${bookId}`)).status).toBe(200);
    expect((await owner('GET', `/boards/${roomId}`)).status).toBe(404);
  });

  it('lists boards and books you opened lately, newest first', async () => {
    const meId = randomUUID();
    const me = as(`account:${meId}`);
    const { body: board } = await me('POST', '/boards', { title: 'Maths' });
    const bookId = await bookOf(me, 'History');
    await me('GET', `/books/${bookId}`);
    await me('GET', `/boards/${board.id}`);
    expect((await me('GET', '/recents')).body).toMatchObject([
      { kind: 'board', title: 'Maths', href: `/b/${board.id}` },
      { kind: 'book', title: 'History', href: `/read/${bookId}` },
    ]);
    expect((await me('GET', '/recents?limit=1')).body).toHaveLength(1);
  });

  it('shows your progress and flashcards due in each book, from your notebook', async () => {
    const me = account();
    const meId = (await me('GET', '/me')).body.id as string;
    const bookId = await bookOf(me);
    const doc = new Y.Doc();
    doc.getMap(NOTEBOOK.progress).set(bookId, { read: '1-10,20', last: 20, at: 1 });
    const cards = doc.getMap(NOTEBOOK.cards);
    cards.set('a', { doc: bookId, due: 0 });
    cards.set('b', { doc: bookId, due: Date.now() + 86_400_000 });
    cards.set('c', { doc: 'another-book', due: 0 });
    await db
      .insert(bookNotebooks)
      .values({ bookId, userId: meId, state: Y.encodeStateAsUpdate(doc) });
    expect((await me('GET', '/books')).body[0].progress).toEqual({
      read: 11,
      last: 20,
      cards: 2,
      due: 1,
    });
  });

  it('keeps a preview of the drawing for the board’s card', async () => {
    const { owner, guest, ownerId, guestId, id } = await boardWithGuest();
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    const put = (who: string, body: Buffer, type = 'image/png') =>
      app.inject({
        method: 'PUT',
        url: `/v1/boards/${id}/preview`,
        headers: { authorization: `Bearer ${who}`, 'content-type': type },
        payload: body,
      });
    expect((await owner('GET', '/boards')).body.items[0].previewUrl).toBeNull();
    expect((await put(`account:${ownerId}`, Buffer.from('<svg/>'), 'image/png')).statusCode).toBe(
      415,
    );
    expect((await put(`account:${ownerId}`, png)).statusCode).toBe(200);
    expect((await owner('GET', '/boards')).body.items[0].previewUrl).toBeTruthy();
    // Someone who can't draw can't change it.
    await owner('PATCH', `/boards/${id}/settings`, { everyoneCanDraw: false });
    expect((await put(`guest:${guestId}`, png)).statusCode).toBe(403);
    void guest;
  });

  it('keeps a library within its space', async () => {
    const meId = randomUUID();
    const me = as(`account:${meId}`);
    await bookOf(me);
    // Fill the library: 21 more of the biggest books.
    await db.insert(books).values(
      Array.from({ length: 21 }, (_, i) => ({
        ownerId: meId,
        name: `Big ${i}`,
        key: `k${i}`,
        bytes: LIMITS.documentBytes,
        pages: 1,
        ready: true,
      })),
    );
    const res = await me('POST', '/books', { name: 'One more', bytes: 100, pages: 1 });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('library_full');
  });
});
