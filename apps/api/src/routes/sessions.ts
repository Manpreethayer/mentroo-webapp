import {
  and,
  asc,
  boardMembers,
  boards,
  desc,
  eq,
  gt,
  isNotNull,
  isNull,
  sessionAudio,
  sessions,
  sessionUpdates,
  sql,
} from '@mentroo/db';
import {
  b64,
  LIMITS,
  PageQuery,
  pageOf,
  Replay,
  ReplayUpdates,
  ReplayUpdatesQuery,
  SESSION_CHANNEL,
  Session,
  SessionListItem,
  type SessionSignal,
  Uuid,
} from '@mentroo/shared';
import { FEATURES } from '@mentroo/shared/constants';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { activeSession, currentUser, enabledBoard, requireBoard } from '../access';
import { HttpError } from '../app';
import { decodeCursor, encodeCursor, toPage } from '../pages';

const AUDIO_TYPES = new Set(['audio/webm', 'audio/ogg', 'audio/mp4']);
/** Rows hold up to 100 ms of everyone's changes, so a page is read in modest bites. */
const UPDATE_PAGE_ROWS = 500;
const UPDATE_PAGE_BYTES = 2 * 1024 * 1024;

const sessionView = (l: typeof sessions.$inferSelect, hasAudio: boolean): Session => ({
  id: l.id,
  boardId: l.boardId,
  startedAt: l.startedAt.toISOString(),
  endedAt: l.endedAt?.toISOString() ?? null,
  durationMs: l.endedAt ? l.endedAt.getTime() - l.startedAt.getTime() : null,
  hasAudio,
});

export const sessionRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, redis, storage, config } = app.deps;
  const signal = (s: SessionSignal) => redis.publish(SESSION_CHANNEL, JSON.stringify(s));

  /** Every replay on every board you're on (yours and shared), newest first, in pages. */
  app.get(
    '/sessions',
    {
      onRequest: app.authenticate,
      schema: { querystring: PageQuery, response: { 200: pageOf(SessionListItem) } },
    },
    async (req) => {
      const user = currentUser(req);
      const limit = req.query.limit ?? 20;
      const after = decodeCursor(req.query.cursor);
      const rows = await db
        .select({
          session: sessions,
          boardTitle: boards.title,
          sort: sql<string>`${sessions.startedAt}::text`,
          hasAudio: sql<boolean>`exists (select 1 from "session_audio" a where a.session_id = "sessions"."id")`,
        })
        .from(sessions)
        .innerJoin(boards, eq(boards.id, sessions.boardId))
        .innerJoin(
          boardMembers,
          and(eq(boardMembers.boardId, boards.id), eq(boardMembers.userId, user.id)),
        )
        .where(
          and(
            enabledBoard,
            isNull(boards.archivedAt),
            isNotNull(sessions.endedAt),
            after
              ? sql`(${sessions.startedAt}, ${sessions.id}) < (${after[0]}::timestamptz, ${after[1]}::uuid)`
              : undefined,
          ),
        )
        .orderBy(desc(sessions.startedAt), desc(sessions.id))
        .limit(limit + 1);
      const page = toPage(rows, limit, (r) => encodeCursor(r.sort, r.session.id));
      return {
        nextCursor: page.nextCursor,
        items: page.items.map((r) => ({
          ...sessionView(r.session, r.hasAudio),
          boardTitle: r.boardTitle,
        })),
      };
    },
  );

  /** A board's sessions, newest first, in pages. */
  app.get(
    '/boards/:id/sessions',
    {
      onRequest: app.authenticateGuest,
      schema: {
        params: z.object({ id: Uuid }),
        querystring: PageQuery,
        response: { 200: pageOf(Session) },
      },
    },
    async (req) => {
      const user = currentUser(req);
      await requireBoard(db, req.params.id, user.id);
      const limit = req.query.limit ?? 20;
      const after = decodeCursor(req.query.cursor);
      const rows = await db
        .select({
          session: sessions,
          sort: sql<string>`${sessions.startedAt}::text`,
          hasAudio: sql<boolean>`exists (select 1 from "session_audio" a where a.session_id = "sessions"."id")`,
        })
        .from(sessions)
        .where(
          and(
            eq(sessions.boardId, req.params.id),
            after
              ? sql`(${sessions.startedAt}, ${sessions.id}) < (${after[0]}::timestamptz, ${after[1]}::uuid)`
              : undefined,
          ),
        )
        .orderBy(desc(sessions.startedAt), desc(sessions.id))
        .limit(limit + 1);
      const page = toPage(rows, limit, (r) => encodeCursor(r.sort, r.session.id));
      return {
        nextCursor: page.nextCursor,
        items: page.items.map((r) => sessionView(r.session, r.hasAudio)),
      };
    },
  );

  /** Start a session (owner). Starting while one is running returns the running one. */
  app.post(
    '/boards/:id/sessions',
    {
      onRequest: app.authenticateGuest,
      schema: { params: z.object({ id: Uuid }), response: { 200: Session } },
    },
    async (req) => {
      const user = currentUser(req);
      const { board } = await requireBoard(db, req.params.id, user.id, 'owner');
      const running = await activeSession(db, board.id);
      if (running) return sessionView(running, false);
      const now = new Date();
      const [session] = await db
        .insert(sessions)
        .values({
          boardId: board.id,
          startedBy: user.id,
          startedAt: now,
          endsAt: user.isAnonymous ? new Date(now.getTime() + LIMITS.guestSessionMs) : null,
        })
        // The partial unique index (one running session per board) makes a double click safe.
        .onConflictDoNothing()
        .returning();
      if (!session) {
        const other = await activeSession(db, board.id);
        if (other) return sessionView(other, false);
        throw new HttpError(500, 'internal', 'Could not start recording.');
      }
      await db.update(boards).set({ lastSessionAt: now }).where(eq(boards.id, board.id));
      await signal({
        boardId: board.id,
        event: {
          type: 'session.started',
          sessionId: session.id,
          startedAt: session.startedAt.toISOString(),
          endsAt: session.endsAt?.toISOString() ?? null,
        },
      });
      return sessionView(session, false);
    },
  );

  app.post(
    '/sessions/:id/end',
    {
      onRequest: app.authenticateGuest,
      schema: { params: z.object({ id: Uuid }), response: { 200: Session } },
    },
    async (req) => {
      const user = currentUser(req);
      const session = await ownSession(req.params.id, user.id);
      const [ended] = await db
        .update(sessions)
        .set({ endedAt: new Date() })
        .where(and(eq(sessions.id, session.id), isNull(sessions.endedAt)))
        .returning();
      if (ended)
        await signal({
          boardId: session.boardId,
          event: { type: 'session.ended', sessionId: session.id },
        });
      return sessionView(ended ?? session, true);
    },
  );

  /**
   * One chunk of session audio from the owner's browser (MediaRecorder, ~10 s each). Chunks are
   * stored as they come, so closing the tab loses at most the last one.
   */
  if (FEATURES.audioCalls)
    app.put(
      '/sessions/:id/audio/:segment/:chunk',
      {
        onRequest: app.authenticateGuest,
        bodyLimit: LIMITS.audioChunkBytes,
        config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
        schema: {
          params: z.object({
            id: Uuid,
            segment: z.coerce.number().int().min(0).max(1_000_000),
            chunk: z.coerce.number().int().min(0).max(100_000),
          }),
          querystring: z.object({ startedAt: z.coerce.number().int().positive() }),
        },
      },
      async (req) => {
        const user = currentUser(req);
        const session = await ownSession(req.params.id, user.id);
        if (session.endedAt && Date.now() - session.endedAt.getTime() > 60_000)
          throw new HttpError(409, 'session_ended', 'This recording has stopped.');
        const body = req.body as Buffer;
        if (!Buffer.isBuffer(body) || body.length === 0)
          throw new HttpError(400, 'bad_request', 'Empty audio chunk.');
        const mime = (req.headers['content-type'] ?? 'audio/webm').split(';')[0] ?? 'audio/webm';
        // What MediaRecorder produces (Chrome and Firefox: webm/ogg; Safari: mp4). Nothing else
        // is stored, so a recording can't be swapped for another kind of file.
        if (!AUDIO_TYPES.has(mime)) throw new HttpError(415, 'unsupported', 'Not an audio file.');
        const { segment, chunk } = req.params;
        const key = `boards/${session.boardId}/sessions/${session.id}/audio/${segment}-${String(chunk).padStart(6, '0')}`;
        await storage.put(config.S3_BUCKET_RECORDINGS, key, body, mime);
        await db
          .insert(sessionAudio)
          .values({
            sessionId: session.id,
            segment,
            chunk,
            segmentStartedAt: new Date(req.query.startedAt),
            mime,
            key,
            bytes: body.length,
          })
          .onConflictDoNothing();
        return { ok: true };
      },
    );

  /**
   * Everything a replay needs. Participants (and hosts with an account) can watch; a guest
   * host is asked to sign in first, which is the point where we ask them to keep their work.
   */
  app.get(
    '/sessions/:id/replay',
    {
      onRequest: app.authenticateGuest,
      schema: { params: z.object({ id: Uuid }), response: { 200: Replay } },
    },
    async (req, reply) => {
      const user = currentUser(req);
      const session = await watchableSession(req.params.id, user);

      const audioRows = await db
        .select()
        .from(sessionAudio)
        .where(eq(sessionAudio.sessionId, session.id))
        .orderBy(asc(sessionAudio.segment), asc(sessionAudio.chunk));

      const segments = new Map<number, { offsetMs: number; mime: string; keys: string[] }>();
      for (const a of audioRows) {
        const s = segments.get(a.segment) ?? {
          offsetMs: Math.max(0, a.segmentStartedAt.getTime() - session.startedAt.getTime()),
          mime: a.mime,
          keys: [],
        };
        s.keys.push(a.key);
        segments.set(a.segment, s);
      }
      const audio = await Promise.all(
        [...segments.entries()].map(async ([segment, s]) => ({
          segment,
          offsetMs: s.offsetMs,
          mime: s.mime,
          chunks: await Promise.all(
            s.keys.map((k) => storage.signedUrl(config.S3_BUCKET_RECORDINGS, k, 6 * 3600)),
          ),
        })),
      );

      reply.header('cache-control', 'private, max-age=60');
      return {
        session: sessionView(session, audio.length > 0),
        startState: session.startState ? b64.encode(session.startState) : '',
        audio,
      };
    },
  );

  /**
   * The session's changes in order, a page at a time: up to UPDATE_PAGE_ROWS rows or about
   * UPDATE_PAGE_BYTES, whichever comes first, so no single response or query grows with the
   * length of the session. The player starts as soon as the first page arrives.
   */
  app.get(
    '/sessions/:id/updates',
    {
      onRequest: app.authenticateGuest,
      config: { rateLimit: { max: 600, timeWindow: '1 minute' } },
      schema: {
        params: z.object({ id: Uuid }),
        querystring: ReplayUpdatesQuery,
        response: { 200: ReplayUpdates },
      },
    },
    async (req, reply) => {
      const user = currentUser(req);
      const session = await watchableSession(req.params.id, user);
      const rows = await db
        .select({ id: sessionUpdates.id, at: sessionUpdates.at, update: sessionUpdates.update })
        .from(sessionUpdates)
        .where(
          and(
            eq(sessionUpdates.sessionId, session.id),
            gt(sessionUpdates.id, req.query.after ?? 0),
          ),
        )
        .orderBy(asc(sessionUpdates.id))
        .limit(UPDATE_PAGE_ROWS + 1);
      const start = session.startedAt.getTime();
      const updates: [number, string][] = [];
      let bytes = 0;
      let next: number | null = null;
      for (const [i, r] of rows.entries()) {
        if (i === UPDATE_PAGE_ROWS || (updates.length > 0 && bytes > UPDATE_PAGE_BYTES)) {
          next = rows[i - 1]?.id ?? null;
          break;
        }
        bytes += r.update.byteLength;
        updates.push([Math.max(0, r.at.getTime() - start), b64.encode(r.update)]);
      }
      // A finished session never changes, so a page can be cached.
      reply.header('cache-control', session.endedAt ? 'private, max-age=3600' : 'no-store');
      return { updates, next };
    },
  );

  /** Anyone on the board can watch; a guest host is asked to sign in first. */
  async function watchableSession(sessionId: string, user: { id: string; isAnonymous: boolean }) {
    const [session] = await db.select().from(sessions).where(eq(sessions.id, sessionId));
    if (!session) throw new HttpError(404, 'not_found', 'Recording not found.');
    const { role } = await requireBoard(db, session.boardId, user.id);
    if (role === 'owner' && user.isAnonymous)
      throw new HttpError(403, 'sign_in_required', 'Sign in to keep and watch your recordings.');
    return session;
  }

  async function ownSession(sessionId: string, userId: string) {
    const [session] = await db.select().from(sessions).where(eq(sessions.id, sessionId));
    if (!session) throw new HttpError(404, 'not_found', 'Recording not found.');
    await requireBoard(db, session.boardId, userId, 'owner');
    return session;
  }
};
