import { randomUUID } from 'node:crypto';
import type { AuthUser } from '@mentroo/auth';
import {
  agreements,
  boardDocs,
  boardFiles,
  boardMembers,
  boards,
  bookNotebooks,
  books,
  createDb,
  eq,
  pageDrafts,
  pageMetrics,
  sessions,
} from '@mentroo/db';
import { testDatabase } from '@mentroo/db/testing';
import { AGREEMENT_VERSION, DOC, LIMITS, LIVE, NOTEBOOK } from '@mentroo/shared';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { buildApp } from '../src/app';
import { endAbandonedSessions, eraseOldBoards } from '../src/cleanup';
import { loadConfig } from '../src/config';
import { createInvites } from '../src/invite';
import { createBoardMedia } from '../src/media';
import { cleanPageImages } from '../src/page-images';
import { expireInsights } from '../src/page-insights';
import type { Sfu } from '../src/sfu';
import { stunOnly } from '../src/turn';

// Exercise the optional endpoints even when the deployed default is board-only.
vi.hoisted(() =>
  vi.stubEnv(
    'NEXT_PUBLIC_MENTROO_FEATURES',
    'audioCalls,videoCalls,recordings,books,readingRooms,privateNotes,flashcards,studyProgress',
  ),
);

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
    copy: async (_bucket: string, from: string, to: string) => {
      const bytes = uploaded.get(from);
      if (!bytes) throw new Error('missing file');
      uploaded.set(to, Buffer.from(bytes));
    },
    put: async (_bucket: string, key: string, body: Uint8Array) => {
      uploaded.set(key, Buffer.from(body));
    },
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
  const needsAgreement = new Set<string>();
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
        email: kind === 'account' ? `${id}@example.com` : null,
        role: 'authenticated',
        isAnonymous: kind === 'guest',
      };
    },
    invites,
    storage,
    turn: stunOnly,
    media,
    signInState: async (id) => {
      if (signInsDeleted.includes(id)) return 'missing';
      if (!needsAgreement.has(id)) return 'accepted';
      const rows = await db.select().from(agreements).where(eq(agreements.userId, id));
      return rows.some((row) => row.version === AGREEMENT_VERSION) ? 'accepted' : 'pending';
    },
    deleteSignIn: async (id) => {
      signInsDeleted.push(id);
    },
  });
  const deps = { db, redis, storage, config };

  const as =
    (token: string) =>
    async (method: 'GET' | 'PUT' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) => {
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
    const result = await owner('PATCH', `/boards/${board.id}/settings`, { sharing: 'editor' });
    const token = result.body.inviteUrl.split('#i=')[1];
    expect((await guest('POST', `/boards/${board.id}/join`, { token })).status).toBe(200);
    return { owner, guest, ownerId, guestId, id: board.id as string, token };
  }

  beforeAll(() => redis.flushdb());

  it.each(['account', 'guest'])(
    'requires an explicit current agreement for %s access',
    async (kind) => {
      const id = randomUUID();
      const me = as(`${kind}:${id}`);
      needsAgreement.add(id);
      const body = {
        version: AGREEMENT_VERSION,
        adult: true,
        acceptTerms: true,
        readPrivacy: true,
      };
      const submit = (data: object) => me('POST', '/me/agreement', data);
      expect((await me('GET', '/me')).body.error).toBe('agreement_required');
      for (const patch of [
        { adult: false },
        { acceptTerms: false },
        { readPrivacy: false },
        { version: 'old' },
        { userId: randomUUID() },
      ]) {
        expect((await submit({ ...body, ...patch })).status).toBe(400);
      }
      expect((await me('GET', '/recents')).status).toBe(403);
      expect((await submit(body)).status).toBe(200);
      const rows = () => db.select().from(agreements).where(eq(agreements.userId, id));
      const first = await rows();
      expect(first).toHaveLength(1);
      expect((await submit(body)).status).toBe(200);
      expect(await rows()).toEqual(first);
      expect((await me('GET', '/me')).status).toBe(200);
      expect((await me('DELETE', '/me')).status).toBe(200);
      expect(await rows()).toEqual([]);
      expect((await submit(body)).status).toBe(401);
      const declining = randomUUID();
      needsAgreement.add(declining);
      expect((await as(`${kind}:${declining}`)('DELETE', '/me')).status).toBe(200);
    },
  );

  it('keeps probes out of user limits and reports failed dependencies', async () => {
    for (const url of ['/healthz', '/readyz']) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode).toBe(200);
      expect(res.headers['x-ratelimit-limit']).toBeUndefined();
    }
    const failed = vi.spyOn(redis, 'ping').mockRejectedValueOnce(new Error('offline'));
    try {
      const live = await app.inject({ method: 'GET', url: '/healthz' });
      expect(live.statusCode).toBe(200);
      const ready = await app.inject({ method: 'GET', url: '/readyz' });
      expect(ready.statusCode).toBe(503);
      expect(ready.json().ok).toBe(false);
    } finally {
      failed.mockRestore();
    }
  });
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

  const draftPage = () => ({
    name: 'Mira',
    handle: `mira-${randomUUID().slice(0, 8)}`,
    title: 'Designer',
    location: '',
    bio: '',
    theme: 'canvas',
    links: [
      {
        id: randomUUID(),
        title: 'Unlisted',
        url: 'https://example.com',
        icon: 'link',
        hidden: true,
        pinned: false,
      },
    ],
    socials: [],
    work: [],
    photo: null,
  });
  const visit = (handle: string, path = '') =>
    app.inject({ method: 'GET', url: `/v1/pages/${handle}${path}` });

  it('applies limits to writes and preserves existing social labels and excess items', async () => {
    const id = randomUUID();
    const owner = as(`account:${id}`);
    const draft = draftPage();
    const save = (revision: number, patch: object) =>
      owner('PUT', '/me/page', { revision, publish: true, draft: { ...draft, ...patch } });
    const url = 'https://example.org';
    const socials = Array.from({ length: 16 }, (_, i) => ({ network: `site${i}`, url }));
    const links = Array.from({ length: 51 }, () => ({ ...draft.links[0], id: randomUUID() }));
    for (const patch of [
      { name: 'a'.repeat(65) },
      { location: 'a'.repeat(71) },
      { socials },
      { links },
      { socials: [{ network: 'a'.repeat(51), url }] },
    ]) {
      expect((await save(0, patch)).status).toBe(400);
    }
    expect((await save(0, { name: '👩🏽‍💻'.repeat(64) })).status).toBe(200);
    const existing = { ...draft, links, socials: [...socials, { network: 'b'.repeat(51), url }] };
    await db.update(pageDrafts).set({ data: existing }).where(eq(pageDrafts.ownerId, id));
    expect((await save(1, { ...existing, title: 'Updated' })).status).toBe(200);
    expect(
      (await save(2, { ...existing, links: [...links, { ...links[0], id: randomUUID() }] })).status,
    ).toBe(400);
    expect((await save(2, { links: links.slice(0, 50) })).status).toBe(200);
    expect((await save(3, existing)).status).toBe(400);
  });

  it('keeps private preview images out of published data and cleans up only unreferenced files', async () => {
    const id = randomUUID();
    const owner = as(`account:${id}`);
    const draft = draftPage();
    const upload = async (payload: Buffer) =>
      app.inject({
        method: 'POST',
        url: '/v1/me/page/thumbnail',
        headers: { authorization: `Bearer account:${id}`, 'content-type': 'image/png' },
        payload,
      });
    expect(
      (
        await as(`guest:${randomUUID()}`)('POST', '/me/page/preview', {
          url: 'https://example.com',
        })
      ).status,
    ).toBe(401);
    expect((await owner('POST', '/me/page/preview', { url: 'http://localhost/' })).body).toEqual(
      {},
    );
    expect((await upload(Buffer.from('invalid'))).statusCode).toBe(400);
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64',
    );
    const image = await upload(png);
    expect(image.statusCode).toBe(200);
    const thumbnail = image.json().id;
    const key = `pages/${id}/${thumbnail}.webp`;
    expect(uploaded.has(key)).toBe(true);
    const link = {
      ...draft.links[0],
      hidden: false,
      thumbnail,
      display: 'rich',
      caption: 'Private details',
    };
    const save = (revision: number, links: object[], publish = true) =>
      owner('PUT', '/me/page', { draft: { ...draft, links }, publish, revision });
    expect((await save(0, [link])).status).toBe(200);
    expect((await visit(draft.handle)).json().thumbnails[thumbnail]).toBeTruthy();
    expect((await save(1, [], false)).status).toBe(200);
    await cleanPageImages(deps, Date.now() + 90000000);
    expect(uploaded.has(key)).toBe(true);
    expect(
      (
        await save(2, [
          { ...link, display: 'compact' },
          { ...link, id: randomUUID(), hidden: true },
        ])
      ).status,
    ).toBe(200);
    const data = (await visit(draft.handle)).json();
    expect(data.links).toHaveLength(1);
    expect(data.links[0].caption).toBeUndefined();
    expect(data.links[0].thumbnail).toBeUndefined();
    expect(data.thumbnails).toEqual({});
    expect((await owner('GET', '/me/page')).body.thumbnails[thumbnail]).toBeTruthy();
    await cleanPageImages(deps, Date.now() + 90000000);
    expect(uploaded.has(key)).toBe(true);
    expect((await save(3, [])).status).toBe(200);
    await cleanPageImages(deps, Date.now() + 90000000);
    expect(uploaded.has(key)).toBe(false);
  });

  it('reports only the caller’s live handle and detects reverted drafts across saves', async () => {
    const owner = account();
    const path = '/me/page/publication';
    const photo = `data:image/jpeg;base64,/9j/${'AAAA'.repeat(32)}`;
    const draft = { ...draftPage(), photo };
    const save = async (revision: number, patch: Partial<typeof draft> = {}) => {
      const result = await owner('PUT', '/me/page', {
        revision,
        publish: revision === 0,
        draft: { ...draft, ...patch },
      });
      expect(result.status).toBe(200);
      return result.body.hasUnpublishedChanges;
    };
    expect((await app.inject({ method: 'GET', url: `/v1${path}` })).statusCode).toBe(401);
    expect((await owner('GET', path)).body).toEqual({ handle: null });
    expect(await save(0)).toBe(false);
    expect(await save(1, { handle: 'mynewhandle' })).toBe(true);
    expect((await owner('GET', path)).body).toEqual({ handle: draft.handle });
    expect((await account()('GET', path)).body).toEqual({ handle: null });
    expect(await save(2)).toBe(false);
    expect(await save(3, { photo: 'data:image/jpeg;base64,/9j/AAAA' })).toBe(true);
    expect(await save(4, { links: [] })).toBe(false);
    expect((await owner('GET', '/me/page')).body.hasUnpublishedChanges).toBe(false);
    expect((await owner('DELETE', path, { revision: 5 })).status).toBe(200);
    expect((await owner('GET', path)).body).toEqual({ handle: null });
  });

  it('keeps drafts separate, reserves unique handles and revokes unpublished pages', async () => {
    const owner = account(),
      draft = draftPage();
    const data = { draft, revision: 0, publish: true };
    expect((await as(`guest:${randomUUID()}`)('PUT', '/me/page', data)).status).toBe(401);
    expect(
      (
        await owner('PUT', '/me/page', {
          ...data,
          draft: { ...draft, links: [{ ...draft.links[0], url: 'javascript:alert(1)' }] },
        })
      ).status,
    ).toBe(400);
    expect((await owner('PUT', '/me/page', { ...data, publish: false })).status).toBe(200);
    expect((await visit(draft.handle)).statusCode).toBe(404);
    expect((await owner('PUT', '/me/page', data)).status).toBe(409);
    expect((await owner('PUT', '/me/page', { ...data, revision: 1 })).status).toBe(200);
    expect((await account()('PUT', '/me/page', data)).status).toBe(409);
    expect(
      (
        await owner('PUT', '/me/page', {
          draft: { ...draft, name: 'New' },
          revision: 2,
          publish: false,
        })
      ).status,
    ).toBe(200);
    expect((await visit(draft.handle)).json()).toMatchObject({ name: 'Mira', links: [] });
    expect((await owner('DELETE', '/me/page/publication', { revision: 3 })).status).toBe(200);
    expect((await visit(draft.handle)).statusCode).toBe(404);
    expect((await owner('GET', '/me/page')).body.draft.name).toBe('New');
    expect((await owner('PUT', '/me/page', { ...data, revision: 4 })).status).toBe(200);
    expect((await owner('DELETE', '/me')).status).toBe(200);
    expect((await visit(draft.handle)).statusCode).toBe(404);
  });

  it('counts only published activity and isolates daily insights by authenticated owner', async () => {
    const ownerId = randomUUID();
    const owner = as(`account:${ownerId}`);
    const { body: board } = await owner('POST', '/boards', { title: 'Drawing' });
    const base = draftPage();
    const id = randomUUID();
    const draft = {
      ...base,
      links: [...base.links, { ...base.links[0], id, title: 'Site', hidden: false }],
      socials: [{ network: 'GitHub', url: 'https://github.com/mira' }],
      bio: 'Hello',
      bioMarks: [{ from: 0, to: 5, href: 'https://hello.example' }],
      work: [{ kind: 'boards', id: board.id }],
    };
    const url = '/me/page/insights';
    const event = (target: string, version = 1) =>
      app.inject({
        method: 'POST',
        url: `/v1/pages/${draft.handle}/events`,
        payload: { version, target },
      });
    const metrics = () => db.select().from(pageMetrics).where(eq(pageMetrics.ownerId, ownerId));
    expect((await owner('PUT', '/me/page', { draft, revision: 0, publish: true })).status).toBe(
      200,
    );
    expect((await event('arbitrary')).statusCode).toBe(400);
    await Promise.all(
      [
        'view',
        'view',
        'view',
        `link:${id}`,
        'social:0',
        'bio:0',
        `work:${board.id}`,
        `work:${randomUUID()}`,
        `link:${base.links[0]?.id}`,
        'social:1',
      ].map(async (target) => {
        const result = await event(target);
        expect(result.statusCode).toBe(204);
        expect(result.body).toBe('');
      }),
    );
    await event('view', 2);
    await event(`link:${id}`, 2);
    expect((await app.inject({ method: 'GET', url: `/v1${url}` })).statusCode).toBe(401);
    expect((await as(`guest:${randomUUID()}`)('GET', url)).status).toBe(401);
    const other = await account()('GET', `${url}?owner=${ownerId}`);
    expect(other.body.destinations).toEqual([]);
    expect(other.body.days.at(-1).views).toBe(0);
    const day = (ago: number) => new Date(Date.now() - ago * 86400000).toISOString().slice(0, 10);
    await db.insert(pageMetrics).values(
      [6, 7, 29, 30].map((ago) => ({
        day: day(ago),
        ownerId,
        kind: 'clicks' as const,
        target: id,
        count: 1,
      })),
    );
    const result = await app.inject({
      method: 'GET',
      url: `/v1${url}`,
      headers: { authorization: `Bearer account:${ownerId}` },
    });
    expect(result.headers['cache-control']).toBe('private, no-store');
    const { days, destinations } = result.json();
    expect(days).toHaveLength(30);
    expect(days[0]).toMatchObject({ day: day(29), clicks: 1 });
    expect(days.at(-1)).toEqual({ day: day(0), views: 3, clicks: 3, opens: 1 });
    expect(destinations).toMatchObject([
      { title: 'Site', week: 2, month: 4 },
      { title: 'GitHub', week: 1 },
      { title: 'Hello', week: 1 },
      { title: 'Drawing', week: 1 },
    ]);
    expect(await metrics()).toHaveLength(9);
    await expireInsights(db);
    expect(await metrics()).toHaveLength(8);
    expect((await visit(draft.handle)).json()).not.toHaveProperty('destinations');
    await owner('DELETE', '/me/page/publication', { revision: 1 });
    await event('view');
    await event('social:0');
    const after = (await owner('GET', url)).body;
    expect(after.days).toEqual(days);
    expect(after.destinations).toHaveLength(2);
    expect(JSON.stringify(after)).not.toContain('GitHub');
    await owner('DELETE', '/me');
    expect(await metrics()).toEqual([]);
  });

  it('only exposes published collection members, with separate opt-in cloning', async () => {
    const owner = account(),
      visitor = account();
    const { body: c } = await owner('POST', '/collections', { title: 'Systems' });
    const create = (title: string) => owner('POST', '/boards', { collectionId: c.id, title });
    const { body: b } = await create('Cache');
    const draft = { ...draftPage(), work: [{ kind: 'collections', id: c.id }] };
    const data = { draft, revision: 0, publish: true };
    expect((await account()('PUT', '/me/page', data)).status).toBe(409);
    expect((await owner('PUT', '/me/page', data)).status).toBe(200);
    const { body: later } = await create('Private');
    const path = `/work/${c.id}`;
    expect((await visit(draft.handle, path)).json()).toEqual([{ id: b.id, title: 'Cache' }]);
    expect((await visit(draft.handle, `${path}/${later.id}`)).statusCode).toBe(404);
    expect((await visit(draft.handle, `${path}/${b.id}`)).json()).toEqual({
      elements: [],
      files: [],
    });
    const clone = () =>
      visitor('POST', `/collections/${c.id}/copy`, { title: 'Mine', fromPage: draft.handle });
    expect((await clone()).status).toBe(403);
    await owner('PATCH', `/collections/${c.id}`, { sharing: 'viewer', allowCloning: true });
    const result = await clone();
    expect(result.status).toBe(200);
    expect((await visitor('GET', `/boards?collection=${result.body.id}`)).body.items).toHaveLength(
      1,
    );
    expect((await visitor('GET', `/boards/${b.id}`)).status).toBe(404);
    await owner('PATCH', `/collections/${c.id}`, { sharing: 'private' });
    expect((await clone()).status).toBe(403);
    await owner('DELETE', `/boards/${b.id}`);
    expect((await visit(draft.handle, path)).statusCode).toBe(404);
  });

  it('separates email invitations from link sessions, including on reset and revoke', async () => {
    const owner = account(),
      visitor = account(),
      uid = randomUUID(),
      person = as(`account:${uid}`);
    const email = `${uid}@example.com`;
    const { body: b } = await owner('POST', '/boards', { title: 'Review' });
    const path = `/boards/${b.id}`,
      members = `${path}/members`,
      invite = `${path}/invitations`;
    expect((await owner('GET', path)).body).toMatchObject({ sharing: 'private', inviteUrl: null });
    expect((await visitor('POST', `${path}/join`, { token: invites.token(b.id, 1) })).status).toBe(
      404,
    );
    expect((await owner('POST', invite, { email: 'bad', permission: 'editor' })).status).toBe(400);
    expect(
      (await owner('POST', invite, { email: email.toUpperCase(), permission: 'viewer' })).body,
    ).toEqual({ sent: false });
    expect((await owner('POST', invite, { email, permission: 'editor' })).status).toBe(409);
    expect((await visitor('GET', path)).status).toBe(404);
    expect((await as(`guest:${uid}`)('GET', path)).status).toBe(404);
    const [pending] = (await owner('GET', members)).body.items;
    expect(pending).toMatchObject({ email, pending: true, permission: 'viewer' });
    expect((await person('GET', path)).body.everyoneCanDraw).toBe(false);
    expect((await person('GET', members)).status).toBe(404);
    expect(
      (await person('POST', invite, { email: 'other@example.com', permission: 'editor' })).status,
    ).toBe(404);
    expect((await owner('GET', `${members}?q=EXAMPLE`)).body.items).toMatchObject([
      { pending: false, email },
    ]);
    const grant = `${invite}/${pending.id}`;
    expect((await person('PATCH', grant, { permission: 'editor' })).status).toBe(404);
    expect((await owner('PATCH', grant, { permission: 'editor' })).status).toBe(200);
    await owner('PATCH', `${path}/settings`, { everyoneCanDraw: false });
    expect((await person('GET', path)).body.everyoneCanDraw).toBe(true);
    const { body: share } = await owner('PATCH', `${path}/settings`, { sharing: 'viewer' });
    const join = (url: string) => visitor('POST', `${path}/join`, { token: url.split('#i=')[1] });
    expect((await join(share.inviteUrl)).body.everyoneCanDraw).toBe(false);
    expect((await owner('GET', members)).body.items).toHaveLength(1);
    const reset = (await owner('POST', `${path}/invite/reset`)).body;
    expect((await visitor('GET', path)).status).toBe(404);
    expect((await join(share.inviteUrl)).status).toBe(404);
    expect((await join(reset.inviteUrl)).status).toBe(200);
    expect((await person('GET', path)).body.everyoneCanDraw).toBe(true);
    await owner('PATCH', `${path}/settings`, { sharing: 'private' });
    expect((await visitor('GET', path)).status).toBe(404);
    expect((await person('GET', path)).status).toBe(200);
    expect((await owner('DELETE', grant)).status).toBe(200);
    expect((await person('GET', path)).status).toBe(404);
    await owner('POST', invite, { email, permission: 'editor' });
    await owner('POST', `${path}/access/revoke`, { detachFrom: null });
    expect((await person('GET', path)).status).toBe(404);
    expect((await owner('GET', members)).body.items).toEqual([]);
  });

  it('inherits restricted collection invitations, protects stale moves, and preserves independent board access', async () => {
    const owner = account(),
      visitor = account(),
      uid = randomUUID(),
      member = as(`account:${uid}`);
    const email = `${uid}@example.com`;
    const { body: c } = await owner('POST', '/collections', { title: 'Study' });
    const path = `/collections/${c.id}`;
    const body = { title: 'Trees', collectionId: c.id };
    await owner('POST', `${path}/invitations`, { email, permission: 'editor' });
    expect((await owner('POST', '/boards', body)).status).toBe(409);
    const { body: b } = await owner('POST', '/boards', { ...body, expectedInvites: true });
    const board = `/boards/${b.id}`;
    expect((await member('GET', '/collections')).body).toMatchObject([
      { id: c.id, sharing: 'editor' },
    ]);
    expect((await member('GET', board)).body.everyoneCanDraw).toBe(true);
    expect((await member('GET', `/boards?collection=${c.id}`)).body.items).toHaveLength(1);
    expect(
      (await member('POST', `${board}/join`, { token: invites.token(b.id, 1) })).body
        .everyoneCanDraw,
    ).toBe(true);
    expect((await member('DELETE', `${board}/members/${uid}`)).status).toBe(409);
    expect((await member('GET', `${path}/members`)).status).toBe(404);
    expect((await owner('GET', `${board}/members`)).body.items).toMatchObject([
      { email, viaCollection: true },
    ]);
    const { body: shared } = await owner('PATCH', path, { sharing: 'viewer', allowCloning: true });
    const token = shared.inviteUrl.split('#i=')[1];
    expect((await visitor('POST', `${path}/join`, { token })).status).toBe(200);
    const reset = (await owner('POST', `${path}/invite/reset`)).body;
    expect(reset.inviteUrl).not.toBe(shared.inviteUrl);
    expect((await visitor('GET', board)).status).toBe(404);
    expect((await visitor('POST', `${path}/join`, { token })).status).toBe(404);
    expect((await owner('POST', `${board}/access/revoke`, { detachFrom: null })).status).toBe(409);
    await owner('POST', `${board}/invitations`, { email, permission: 'viewer' });
    expect((await member('GET', board)).body.everyoneCanDraw).toBe(true);
    const first = (await owner('GET', `${board}/members?limit=1`)).body;
    expect(first.items).toHaveLength(1);
    expect(
      (await owner('GET', `${board}/members?limit=1&cursor=${first.nextCursor}`)).body.items,
    ).toHaveLength(1);
    expect((await member('POST', `${path}/access/revoke`)).status).toBe(404);
    expect((await owner('POST', `${path}/access/revoke`)).body).toMatchObject({
      sharing: 'private',
      hasInvites: false,
      allowCloning: false,
    });
    expect((await member('GET', path)).status).toBe(404);
    expect((await member('GET', board)).body.everyoneCanDraw).toBe(false);
    await owner('POST', `${path}/invitations`, { email, permission: 'editor' });
    expect(
      (await owner('POST', `${board}/access/revoke`, { detachFrom: c.id })).body.collection,
    ).toBeNull();
    expect((await member('GET', board)).status).toBe(404);
  });

  it('shares current and future boards without adding permanent board grants', async () => {
    const owner = account(),
      other = account(),
      guestId = randomUUID(),
      guest = as(`guest:${guestId}`);
    const { body: c } = await owner('POST', '/collections', { title: 'System design' });
    const path = `/collections/${c.id}`;
    expect(c.sharing).toBe('private');
    expect(c.inviteUrl).toBeNull();
    const { body: b } = await owner('POST', '/boards', { title: 'Caching', collectionId: c.id });
    expect((await owner('GET', '/boards?collection=root')).body.items).toHaveLength(0);
    expect((await other('GET', path)).status).toBe(404);
    expect((await other('POST', '/boards', { title: 'Foreign', collectionId: c.id })).status).toBe(
      404,
    );
    expect((await other('PATCH', path, { sharing: 'editor' })).status).toBe(404);
    expect((await other('DELETE', path)).status).toBe(404);
    const { body: shared } = await owner('PATCH', path, { sharing: 'viewer' });
    const token = shared.inviteUrl.split('#i=')[1];
    expect((await guest('POST', `${path}/join`, { token })).body.inviteUrl).toBeNull();
    expect((await guest('GET', `/boards?collection=${c.id}`)).body.items[0].id).toBe(b.id);
    expect((await other('GET', `/boards?collection=${c.id}`)).body.items).toHaveLength(0);
    expect((await guest('GET', `/boards/${b.id}`)).body.everyoneCanDraw).toBe(false);
    const student = account();
    await student('POST', `${path}/join`, { token });
    expect((await student('GET', '/boards?scope=shared')).body.items).toHaveLength(0);
    expect((await student('GET', '/boards?scope=shared&q=cach')).body.items).toHaveLength(1);
    await student('DELETE', `${path}/membership`);
    expect((await student('GET', '/boards?scope=shared&q=cach')).body.items).toHaveLength(0);
    expect((await student('GET', `/boards/${b.id}`)).status).toBe(404);
    const preview = () =>
      app.inject({
        method: 'PUT',
        url: `/v1/boards/${b.id}/preview`,
        headers: { authorization: `Bearer guest:${guestId}`, 'content-type': 'image/png' },
        payload: Buffer.from([137, 80]),
      });
    expect((await preview()).statusCode).toBe(403);
    expect((await owner('POST', '/boards', { title: 'Stale', collectionId: c.id })).status).toBe(
      409,
    );
    const { body: second } = await owner('POST', '/boards', {
      title: 'DNS',
      collectionId: c.id,
      expectedSharing: 'viewer',
    });
    expect((await guest('GET', `/boards/${second.id}`)).status).toBe(200);
    expect(
      (await other('PATCH', `/boards/${second.id}/collection`, { collectionId: null })).status,
    ).toBe(404);
    await owner('PATCH', path, { sharing: 'editor' });
    expect((await guest('GET', `/boards/${b.id}`)).body.everyoneCanDraw).toBe(true);
    await owner('PATCH', `/boards/${b.id}/settings`, { everyoneCanDraw: false });
    expect((await preview()).statusCode).toBe(403);
    await owner('PATCH', `/boards/${second.id}/collection`, { collectionId: null });
    expect((await guest('GET', `/boards/${second.id}`)).status).toBe(404);
    await owner('PATCH', `/boards/${b.id}/settings`, { sharing: 'viewer' });
    await guest('POST', `/boards/${b.id}/join`, { token: invites.token(b.id, 1) });
    await owner('PATCH', path, { sharing: 'private' });
    expect((await guest('GET', path)).status).toBe(404);
    expect((await guest('GET', `/boards/${b.id}`)).body.collection).toBeNull();
    await owner('PATCH', path, { sharing: 'viewer' });
    expect((await guest('POST', `${path}/join`, { token })).status).toBe(404);
    expect((await guest('GET', path)).status).toBe(404);
    await owner('DELETE', path);
    expect((await owner('GET', '/boards?collection=root')).body.items).toHaveLength(2);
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

  it('makes private, independent copies only with the correct owner grant', async () => {
    const { owner, id, guest, token } = await boardWithGuest();
    const viewer = account();
    const stranger = account();
    const path = `/boards/${id}`;
    const copy = { title: 'My version' };
    expect((await viewer('POST', `${path}/join`, { token })).body.allowCloning).toBe(false);
    expect((await viewer('GET', '/recents')).body).toMatchObject([{ id, allowCloning: false }]);
    expect((await viewer('POST', `${path}/copy`, copy)).status).toBe(403);
    expect((await viewer('PATCH', `${path}/settings`, { allowCloning: true })).status).toBe(404);
    await owner('PATCH', `${path}/settings`, { everyoneCanDraw: false });
    expect(
      (await owner('PATCH', `${path}/settings`, { allowCloning: true })).body.everyoneCanDraw,
    ).toBe(false);
    const recent = (await viewer('GET', '/recents')).body;
    expect(recent).toMatchObject([{ id, allowCloning: true }]);
    expect(recent[0]).not.toHaveProperty('collectionId');
    expect((await stranger('POST', `${path}/copy`, copy)).status).toBe(404);
    expect((await guest('POST', `${path}/copy`, copy)).status).not.toBe(200);
    const doc = new Y.Doc();
    const fileId = 'image123';
    const key = `boards/${id}/files/${fileId}`;
    doc.getMap(DOC.elements).set('photo', { type: 'image', fileId });
    doc.getMap(DOC.elements).set('old', { type: 'image', fileId: 'discarded', isDeleted: true });
    doc.getMap(DOC.files).set(fileId, { mimeType: 'image/png' });
    doc.getMap(DOC.files).set('discarded', { mimeType: 'image/png' });
    await db.insert(boardDocs).values({ boardId: id, state: Y.encodeStateAsUpdate(doc) });
    doc.destroy();
    await db.insert(boardFiles).values({ boardId: id, fileId, key, mime: 'image/png', bytes: 3 });
    expect((await viewer('POST', `${path}/copy`, copy)).status).toBe(500);
    expect((await viewer('GET', '/boards')).body.items).toHaveLength(0);
    expect(erased.some((prefix) => prefix.includes(id))).toBe(false);
    uploaded.set(key, Buffer.from('pic'));
    const { body: cloned } = await viewer('POST', `${path}/copy`, copy);
    expect(cloned.id).toBeTruthy();
    expect((await owner('GET', `/boards/${cloned.id}`)).status).toBe(404);
    expect((await viewer('GET', `/boards/${cloned.id}`)).body).toMatchObject({
      allowCloning: false,
      role: 'owner',
      title: copy.title,
      collection: null,
    });
    expect(uploaded.get(`boards/${cloned.id}/files/${fileId}`)).toEqual(Buffer.from('pic'));
    const [stored] = await db.select().from(boardDocs).where(eq(boardDocs.boardId, cloned.id));
    const fresh = new Y.Doc();
    if (stored) Y.applyUpdate(fresh, stored.state);
    expect(Array.from(fresh.getMap(DOC.elements).keys())).toEqual(['photo']);
    expect(Array.from(fresh.getMap(DOC.files).keys())).toEqual([fileId]);
    fresh.destroy();
    await owner('PATCH', `${path}/settings`, { allowCloning: false });
    expect((await viewer('POST', `${path}/copy`, copy)).status).toBe(403);
    expect((await owner('POST', `${path}/copy`, copy)).status).toBe(200);
    await owner('DELETE', path);
    expect((await owner('POST', `${path}/copy`, copy)).status).toBe(404);
    expect((await viewer('GET', `/boards/${cloned.id}`)).status).toBe(200);
  });

  it('collection cloning is separate from individual grants and resets when private', async () => {
    const owner = account(),
      member = account(),
      other = account();
    const { body: c } = await owner('POST', '/collections', { title: 'Course' });
    const path = `/collections/${c.id}`;
    const copy = { title: 'My course' };
    const { body: b } = await owner('POST', '/boards', { title: 'Data', collectionId: c.id });
    const { body: old } = await owner('POST', '/boards', { title: 'Draft', collectionId: c.id });
    await owner('DELETE', `/boards/${old.id}`);
    const { body: share } = await owner('PATCH', path, { sharing: 'editor' });
    const token = share.inviteUrl.split('#i=')[1];
    await member('POST', `${path}/join`, { token });
    expect((await member('POST', `${path}/copy`, copy)).status).toBe(403);
    const { body: on } = await owner('PATCH', path, { allowCloning: true });
    expect(on.inviteUrl).toBe(share.inviteUrl);
    expect(
      (
        await owner('POST', '/boards', {
          title: 'Stale',
          collectionId: c.id,
          expectedSharing: 'editor',
        })
      ).status,
    ).toBe(409);
    expect((await member('POST', `/boards/${b.id}/copy`, copy)).status).toBe(403);
    expect((await other('POST', `${path}/copy`, copy)).status).toBe(404);
    const { body: clone } = await member('POST', `${path}/copy`, copy);
    const clonePath = `/collections/${clone.id}`;
    expect((await member('GET', clonePath)).body).toMatchObject({
      owner: true,
      boardCount: 1,
      sharing: 'private',
      allowCloning: false,
      inviteUrl: null,
    });
    expect((await owner('GET', clonePath)).status).toBe(404);
    const [item] = (await member('GET', `/boards?collection=${clone.id}`)).body.items;
    expect(item.title).toBe('Data');
    expect(item.id).not.toBe(b.id);
    expect((await owner('PATCH', path, { sharing: 'private' })).body.allowCloning).toBe(false);
    expect((await member('POST', `${path}/copy`, copy)).status).toBe(404);
    expect((await member('GET', clonePath)).body.boardCount).toBe(1);
    expect((await owner('POST', `${path}/copy`, copy)).status).toBe(200);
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
    const shared = async (host: ReturnType<typeof as>, member: ReturnType<typeof as>) => {
      const { body: c } = await host('POST', '/collections', { title: 'Studies' });
      const path = `/collections/${c.id}`;
      const { body } = await host('PATCH', path, { sharing: 'viewer' });
      const token = body.inviteUrl.split('#i=')[1];
      expect((await member('POST', `${path}/join`, { token })).status).toBe(200);
      return { path, token };
    };
    const own = await shared(mine.owner, theirs.owner);
    const joined = await shared(theirs.owner, mine.owner);
    expect((await mine.owner('DELETE', '/me')).status).toBe(200);
    expect(signInsDeleted).toContain(mine.ownerId);
    expect((await theirs.owner('GET', own.path)).status).toBe(404);
    expect((await account()('POST', `${own.path}/join`, { token: own.token })).status).toBe(404);
    expect((await mine.owner('GET', joined.path)).status).toBe(401);
    expect((await mine.owner('POST', `/boards/${mine.id}/restore`)).status).toBe(401);
    expect((await mine.owner('GET', '/me')).status).toBe(401);
    expect((await mine.owner('POST', '/boards', { title: 'New' })).status).toBe(401);
    expect((await theirs.owner('GET', joined.path)).status).toBe(200);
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

  it('keeps previews on board cards and omits them from Recent', async () => {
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
    for (const member of [owner, guest]) {
      const [recent] = (await member('GET', '/recents')).body;
      expect(recent.id).toBe(id);
      expect(recent).not.toHaveProperty('previewUrl');
      expect(recent).not.toHaveProperty('previewKey');
    }
    expect((await account()('GET', '/recents')).body).toEqual([]);
    // Simulate a legacy link membership still present on a now-private board.
    await db.update(boards).set({ sharing: 'private' }).where(eq(boards.id, id));
    expect((await guest('GET', '/recents')).body).toEqual([]);
    await db.update(boards).set({ sharing: 'editor' }).where(eq(boards.id, id));
    // Someone who can't draw can't change it.
    await owner('PATCH', `/boards/${id}/settings`, { everyoneCanDraw: false });
    expect((await put(`guest:${guestId}`, png)).statusCode).toBe(403);
    expect((await guest('DELETE', `/boards/${id}/preview`)).status).toBe(403);
    expect((await owner('DELETE', `/boards/${id}/preview`)).status).toBe(200);
    expect((await owner('GET', '/boards')).body.items[0].previewUrl).toBeNull();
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
