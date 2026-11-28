import {
  and,
  asc,
  boards,
  desc,
  eq,
  isNull,
  sessionAudio,
  sessions,
  sessionUpdates,
  sql,
} from '@mentroo/db';
import {
  b64,
  LIMITS,
  Replay,
  SESSION_CHANNEL,
  Session,
  type SessionSignal,
  Uuid,
} from '@mentroo/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { activeSession, currentUser, requireBoard } from '../access';
import { HttpError } from '../app';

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

  app.get(
    '/boards/:id/sessions',
    {
      onRequest: app.authenticateGuest,
      schema: { params: z.object({ id: Uuid }), response: { 200: z.array(Session) } },
    },
    async (req) => {
      const user = currentUser(req);
      await requireBoard(db, req.params.id, user.id);
      const rows = await db
        .select({
          session: sessions,
          hasAudio: sql<boolean>`exists (select 1 from ${sessionAudio} where ${sessionAudio.sessionId} = ${sessions.id})`,
        })
        .from(sessions)
        .where(eq(sessions.boardId, req.params.id))
        .orderBy(desc(sessions.startedAt))
        .limit(200);
      return rows.map((r) => sessionView(r.session, r.hasAudio));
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
        throw new HttpError(500, 'internal', 'Could not start the session.');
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
        throw new HttpError(409, 'session_ended', 'This session has ended.');
      const body = req.body as Buffer;
      if (!Buffer.isBuffer(body) || body.length === 0)
        throw new HttpError(400, 'bad_request', 'Empty audio chunk.');
      const mime = (req.headers['content-type'] ?? 'audio/webm').split(';')[0] ?? 'audio/webm';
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
      const [session] = await db.select().from(sessions).where(eq(sessions.id, req.params.id));
      if (!session) throw new HttpError(404, 'not_found', 'Session not found.');
      const { role } = await requireBoard(db, session.boardId, user.id);
      if (role === 'owner' && user.isAnonymous)
        throw new HttpError(403, 'sign_in_required', 'Sign in to keep and watch your replays.');

      const updates = await db
        .select({ at: sessionUpdates.at, update: sessionUpdates.update })
        .from(sessionUpdates)
        .where(eq(sessionUpdates.sessionId, session.id))
        .orderBy(asc(sessionUpdates.id));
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

      const start = session.startedAt.getTime();
      reply.header('cache-control', 'private, max-age=60');
      return {
        session: sessionView(session, audio.length > 0),
        startState: session.startState ? b64.encode(session.startState) : '',
        updates: updates.map(
          (u) => [Math.max(0, u.at.getTime() - start), b64.encode(u.update)] as [number, string],
        ),
        audio,
      };
    },
  );

  async function ownSession(sessionId: string, userId: string) {
    const [session] = await db.select().from(sessions).where(eq(sessions.id, sessionId));
    if (!session) throw new HttpError(404, 'not_found', 'Session not found.');
    await requireBoard(db, session.boardId, userId, 'owner');
    return session;
  }
};
