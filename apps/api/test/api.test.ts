import { randomUUID } from 'node:crypto';
import type { AuthUser } from '@mentroo/auth';
import { boardMembers, boards, createDb, eq, sessions } from '@mentroo/db';
import { testDatabase } from '@mentroo/db/testing';
import { LIVE } from '@mentroo/shared';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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
  const storage = {
    put: async () => {},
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
    (token: string) => async (method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) => {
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
});
