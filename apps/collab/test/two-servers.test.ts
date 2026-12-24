import { type ChildProcess, spawn } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { HocuspocusProvider } from '@hocuspocus/provider';
import {
  agreements,
  and,
  asc,
  boardBooks,
  boardMembers,
  boards,
  bookNotebooks,
  books,
  createDb,
  eq,
  profiles,
  sessions,
  sessionUpdates,
} from '@mentroo/db';
import { testDatabase } from '@mentroo/db/testing';
import {
  AGREEMENT_VERSION,
  notebookName,
  PEOPLE_CHANNEL,
  type PeopleSignal,
  SESSION_CHANNEL,
} from '@mentroo/shared';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';

/** Two real collab servers sharing one board, as when hosted on more than one machine. */
const pg = await testDatabase('collab');
const SECRET = 'a-jwt-secret-that-only-these-tests-use';
const SUPABASE_URL = 'http://auth.test';
const PORTS = [4191, 4192] as const;

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
function tokenFor(id: string) {
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({
    sub: id,
    iss: `${SUPABASE_URL}/auth/v1`,
    aud: 'authenticated',
    exp: Math.floor(Date.now() / 1000) + 3600,
  })}`;
  return `${body}.${createHmac('sha256', SECRET).update(body).digest('base64url')}`;
}
const until = async (what: string, ok: () => boolean | Promise<boolean>) => {
  for (let i = 0; i < 100; i++) {
    if (await ok()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`timed out: ${what}`);
};

describe.skipIf(!pg)('two collab servers', () => {
  const { db, close } = createDb(pg?.url ?? '', { max: 2 });
  const redis = new Redis('redis://127.0.0.1:6380/10');
  const servers: ChildProcess[] = [];
  const people: ReturnType<typeof connect>[] = [];
  const boardId = randomUUID();
  const host = randomUUID();
  const asha = randomUUID();
  const ravi = randomUUID();

  function connect(userId: string, port: number, name: string = boardId) {
    const events: string[] = [];
    const doc = new Y.Doc();
    const provider = new HocuspocusProvider({
      url: `ws://127.0.0.1:${port}`,
      name,
      document: doc,
      token: tokenFor(userId),
      onStateless: ({ payload }) => events.push(JSON.parse(payload).type),
    });
    return { provider, doc, events, map: doc.getMap('elements') };
  }

  beforeAll(async () => {
    await redis.flushdb();
    for (const id of [host, asha, ravi]) {
      await db.insert(profiles).values({ id, displayName: 'Someone' });
      await db.insert(agreements).values({ userId: id, version: AGREEMENT_VERSION });
    }
    await db
      .insert(boards)
      .values({ id: boardId, ownerId: host, sharing: 'editor', title: 'Test' });
    await db.insert(boardMembers).values([
      { boardId, userId: host, role: 'owner' },
      { boardId, userId: asha, role: 'participant' },
      { boardId, userId: ravi, role: 'participant' },
    ]);
    for (const port of PORTS)
      servers.push(
        spawn(
          process.execPath,
          ['--import', 'tsx', '--conditions=@mentroo/source', 'src/index.ts'],
          {
            env: {
              ...process.env,
              NEXT_PUBLIC_MENTROO_FEATURES: 'audioCalls,books,readingRooms,recordings',
              COLLAB_PORT: String(port),
              COLLAB_REDIS_SYNC: 'true',
              DATABASE_URL: pg?.url,
              REDIS_URL: 'redis://127.0.0.1:6380/10',
              SUPABASE_URL,
              SUPABASE_JWT_SECRET: SECRET,
            },
            stdio: 'inherit',
          },
        ),
      );
    for (const port of PORTS)
      await until('server up', () =>
        fetch(`http://127.0.0.1:${port}/readyz`).then(
          (r) => r.ok,
          () => false,
        ),
      );
  });
  afterAll(async () => {
    for (const p of people) p.provider.destroy();
    const exits = servers.map((s) => once(s, 'exit'));
    for (const s of servers) s.kill('SIGTERM');
    await Promise.all(exits);
    redis.disconnect();
    await close();
    await pg?.drop();
  });

  it('refuses board access when a member has only accepted an older version', async () => {
    const userId = randomUUID();
    await db.insert(profiles).values({ id: userId, displayName: 'Pending' });
    await db.insert(agreements).values({ userId, version: 'old' });
    await db.insert(boardMembers).values({ boardId, userId, role: 'participant' });
    const client = connect(userId, PORTS[0]);
    try {
      let refused = false;
      client.provider.on('authenticationFailed', () => {
        refused = true;
      });
      await until('old agreement refused', () => refused);
      expect(client.provider.isSynced).toBe(false);
    } finally {
      client.provider.destroy();
    }
  });

  it('syncs, records one complete replay, and only removes the person removed', async () => {
    const h = connect(host, PORTS[0]);
    const a = connect(asha, PORTS[0]);
    const r = connect(ravi, PORTS[1]);
    people.push(h, a, r);
    await until('all synced', () => people.every((p) => p.provider.isSynced));

    h.map.set('before', 1);
    await until('crosses servers', () => r.map.get('before') === 1);

    // Both servers record: people draw on each at once, from the moment it starts.
    const [session] = await db.insert(sessions).values({ boardId, startedBy: host }).returning();
    const sessionId = session?.id as string;
    await redis.publish(
      SESSION_CHANNEL,
      JSON.stringify({
        boardId,
        event: { type: 'session.started', sessionId, startedAt: new Date().toISOString() },
      }),
    );
    for (let i = 0; i < 40; i++) {
      h.map.set(`h${i % 4}`, i);
      r.map.set(`r${i % 4}`, i);
      await new Promise((x) => setTimeout(x, 10));
    }
    await until('everyone agrees', () => {
      const all = people.map((p) => JSON.stringify(Object.entries(p.map.toJSON()).sort()));
      return all[0] === all[1] && all[1] === all[2];
    });
    const final = h.map.toJSON();
    await redis.publish(
      SESSION_CHANNEL,
      JSON.stringify({ boardId, event: { type: 'session.ended', sessionId } }),
    );
    await until('told it ended', () => people.every((p) => p.events.includes('session.ended')));
    // Once each, not once per server.
    expect(h.events).toEqual(['session.started', 'session.ended']);
    for (const p of [a, r])
      expect(p.events).toEqual(['board.permission', 'session.started', 'session.ended']);

    await until('replay written and complete', async () => {
      const [s] = await db.select().from(sessions).where(eq(sessions.id, sessionId));
      if (!s?.startState) return false;
      const doc = new Y.Doc();
      Y.applyUpdate(doc, s.startState);
      const rows = await db
        .select()
        .from(sessionUpdates)
        .where(eq(sessionUpdates.sessionId, sessionId))
        .orderBy(asc(sessionUpdates.id));
      for (const u of rows) Y.applyUpdate(doc, u.update);
      const got = doc.getMap('elements').toJSON();
      return Object.keys(final).every((k) => got[k] === final[k]);
    });

    // The bug this guards against: everyone on the *other* server was told they'd been removed.
    for (const p of people) p.events.length = 0;
    await redis.publish(
      PEOPLE_CHANNEL,
      JSON.stringify({ boardId, action: 'mute', userId: asha } satisfies PeopleSignal),
    );
    await redis.publish(
      PEOPLE_CHANNEL,
      JSON.stringify({ boardId, action: 'remove', userId: asha } satisfies PeopleSignal),
    );
    await until('removed', () => a.events.includes('board.removed'));
    await new Promise((x) => setTimeout(x, 800));
    expect(a.events).toEqual(['call.muted', 'board.removed']);
    expect(h.events).toEqual([]);
    expect(r.events).toEqual([]);
  });

  it('keeps notebooks private: only for readers of the book, writable on a view-only board', async () => {
    // Books are read together in reading rooms: make this one a room for the host's book.
    await db
      .update(boards)
      .set({ everyoneCanDraw: false, kind: 'reading' })
      .where(eq(boards.id, boardId));
    // The host's book, in the room: Ravi can read it, so he has a notebook on it.
    const bookId = randomUUID();
    await db.insert(books).values({
      id: bookId,
      ownerId: host,
      name: 'Physics',
      key: 'k',
      bytes: 1,
      pages: 1,
      ready: true,
    });
    const refused = async (userId: string, name: string) => {
      const c = connect(userId, PORTS[0], name);
      let no = false;
      c.provider.on('authenticationFailed', () => {
        no = true;
      });
      await until('refused', () => no);
      c.provider.destroy();
    };
    // Not on the board yet: no notebook. And nobody opens someone else's, not even the host.
    await refused(ravi, notebookName(bookId, ravi));
    await db.insert(boardBooks).values({ boardId, bookId, addedBy: host });
    await refused(host, notebookName(bookId, ravi));

    const r = connect(ravi, PORTS[1], notebookName(bookId, ravi));
    await until('synced', () => r.provider.isSynced);
    r.doc.getMap('marks').set('m1', { note: 'mine' });
    await until('saved', async () => {
      const [row] = await db
        .select()
        .from(bookNotebooks)
        .where(and(eq(bookNotebooks.bookId, bookId), eq(bookNotebooks.userId, ravi)));
      if (!row) return false;
      const saved = new Y.Doc();
      Y.applyUpdate(saved, row.state);
      return saved.getMap('marks').has('m1');
    });
    r.provider.destroy();
  });

  it('lets nobody onto a board they aren’t on, and drops a view-only person’s edits', async () => {
    // Someone who was never added: the server refuses the board, whatever its id.
    const stranger = connect(randomUUID(), PORTS[0]);
    let refused = false;
    stranger.provider.on('authenticationFailed', () => {
      refused = true;
    });
    await until('stranger refused', () => refused);
    expect(stranger.map.size).toBe(0);
    stranger.provider.destroy();

    // The board is view-only now (the previous test turned drawing off): Ravi's edits are dropped
    // by the server, so the host, on the other server, never sees them.
    const h = connect(host, PORTS[0]);
    const r = connect(ravi, PORTS[1]);
    await until('both synced', () => h.provider.isSynced && r.provider.isSynced);
    h.map.set('host-was-here', 1);
    await until('host edit arrives', () => r.map.get('host-was-here') === 1);
    r.map.set('viewer-tried', 1);
    await new Promise((x) => setTimeout(x, 1500));
    expect(h.map.has('viewer-tried')).toBe(false);
    h.provider.destroy();
    r.provider.destroy();
  });
});
