// Error reports start before anything else runs.
import './sentry';
import { Redis as RedisExtension } from '@hocuspocus/extension-redis';
import { type Document, type Extension, OutgoingMessage, Server } from '@hocuspocus/server';
import { type AuthUser, createTokenVerifier } from '@mentroo/auth';
import {
  agreements,
  and,
  boardDocs,
  bookNotebooks,
  bookReadableBy,
  books,
  createDb,
  createReadinessCheck,
  eq,
  isNull,
  resolveBoardAccess,
  sessions,
  sessionUpdates,
  sql,
} from '@mentroo/db';
import {
  AGREEMENT_VERSION,
  type CollabEvent,
  FEATURES,
  LIMITS,
  LIVE,
  PEOPLE_CHANNEL,
  type PeopleSignal,
  SESSION_CHANNEL,
  type SessionSignal,
  SNAPSHOT_CHANNEL,
} from '@mentroo/shared';
import * as Sentry from '@sentry/node';
import { Redis } from 'ioredis';
import * as Y from 'yjs';
import { z } from 'zod';
import { checkMessage } from './messages';
import { parseName } from './names';
import { pruneDeleted } from './prune';
import { SessionLog } from './session-log';

const env = z
  .object({
    COLLAB_PORT: z.coerce.number().int().default(4101),
    DATABASE_URL: z.string().default('postgresql://postgres:postgres@127.0.0.1:55322/postgres'),
    REDIS_URL: z.string().default('redis://127.0.0.1:6380'),
    SUPABASE_URL: z.string().default('http://127.0.0.1:55321'),
    SUPABASE_JWT_SECRET: z.string().optional(),
    /** Run more than one collab instance: documents sync between them through Redis. */
    COLLAB_REDIS_SYNC: z.enum(['true', 'false']).default('false'),
  })
  .parse(process.env);

const log = (msg: string, extra: Record<string, unknown> = {}) =>
  console.log(JSON.stringify({ t: new Date().toISOString(), msg, ...extra }));

const { db, close, ping } = createDb(env.DATABASE_URL, { max: 5 });
const verify = createTokenVerifier({
  supabaseUrl: env.SUPABASE_URL,
  jwtSecret: env.SUPABASE_JWT_SECRET,
});
const redis = new Redis(env.REDIS_URL);
const sub = new Redis(env.REDIS_URL);
const ready = createReadinessCheck(() => Promise.all([ping(), redis.ping()]));

interface Ctx {
  user: AuthUser;
  role: 'owner' | 'participant';
  viaCollection?: string;
  canEdit?: boolean;
  revision?: number;
}

/* ------------------------------------------------------------------ session recording */

/**
 * While a session runs, every change made by a participant is appended to `session_updates`
 * with its time, after `sessions.start_state` captured the board as it was. That pair is the
 * replay.
 */
const recording = new Map<string, { sessionId: string }>();
const sessionLog = new SessionLog(
  (rows) => db.insert(sessionUpdates).values(rows),
  (sessionId, err) => {
    log('session changes dropped', {
      sessionId,
      errorType: err instanceof Error ? err.name : 'Error',
    });
    Sentry.captureException(err, { tags: { what: 'recording write' }, extra: { sessionId } });
    for (const [boardId, rec] of recording)
      if (rec.sessionId === sessionId) logWholeBoard(boardId, sessionId);
  },
);
const flusher = setInterval(() => void sessionLog.flush(), 1000);

/**
 * Yjs holds back every change that builds on one it's missing, so a single gap would freeze a
 * replay from there on. Logging the whole board fills any gap.
 */
function logWholeBoard(boardId: string, sessionId: string) {
  const doc = server.hocuspocus.documents.get(boardId);
  if (doc) sessionLog.add(sessionId, Y.encodeStateAsUpdate(doc));
}

async function startRecording(boardId: string, sessionId: string, doc: Y.Doc) {
  if (recording.get(boardId)?.sessionId === sessionId) return;
  recording.set(boardId, { sessionId });
  // First instance to get here records the starting point.
  const first = await db
    .update(sessions)
    .set({ startState: Y.encodeStateAsUpdate(doc) })
    .where(and(eq(sessions.id, sessionId), isNull(sessions.startState)))
    .returning({ id: sessions.id });
  // A second server, or a restart mid-session: there may be changes since that nobody logged.
  if (!first.length) sessionLog.add(sessionId, Y.encodeStateAsUpdate(doc));
  await markLive();
  log('recording session', { boardId, sessionId });
}

async function stopRecording(boardId: string, sessionId: string) {
  if (recording.get(boardId)?.sessionId !== sessionId) return;
  recording.delete(boardId);
  await sessionLog.flush();
  log('stopped recording', { boardId, sessionId });
}

/**
 * Says which recorded sessions still have someone on the board. The API ends the ones that go
 * quiet (a host who closed their laptop), or they'd record forever.
 */
async function markLive() {
  const p = redis.pipeline().set(LIVE.sinceKey, Date.now(), 'NX');
  for (const { sessionId } of recording.values())
    p.set(LIVE.key(sessionId), 1, 'EX', LIVE.idleSeconds);
  await p.exec();
}
const heartbeat = setInterval(() => {
  markLive().catch((err) => {
    log('live mark failed', { errorType: err instanceof Error ? err.name : 'Error' });
    Sentry.captureException(err, { tags: { what: 'live mark' } });
  });
}, 60_000);

/** Which connection set each awareness client id, per board (see messages.ts). */
const awarenessOwners = new Map<string, Map<number, string>>();

/* ------------------------------------------------------------------ server */

const extensions: Extension[] = [];
if (env.COLLAB_REDIS_SYNC === 'true') {
  // With several servers, only one saves a board at a time: the others fail to take its Redis
  // lock and skip that save, which is how the extension is meant to work. Hocuspocus still prints
  // each skip as an error with a stack trace, hundreds a minute under load, burying real errors.
  // Drop exactly that message; every other error is printed as before.
  const printError = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    const err = args[1] as { cause?: unknown } | undefined;
    if (
      args[0] === 'Caught error during storeDocumentHooks' &&
      typeof err?.cause === 'string' &&
      err.cause.startsWith('Could not acquire lock')
    )
      return;
    printError(...args);
  };
}
if (env.COLLAB_REDIS_SYNC === 'true')
  extensions.push(new RedisExtension({ createClient: () => new Redis(env.REDIS_URL) }));

const server = new Server(
  {
    port: env.COLLAB_PORT,
    quiet: true,
    // Full-document writes to Postgres: at most every 2 s while busy, at least every 10 s.
    debounce: 2000,
    maxDebounce: 10_000,
    timeout: 30_000,
    extensions,

    async onRequest({ request, response }) {
      if (request.url === '/healthz' || request.url === '/readyz') {
        const ok =
          request.url === '/healthz' ||
          (redis.status === 'ready' && sub.status === 'ready' && (await ready()));
        response.writeHead(ok ? 200 : 503, {
          'content-type': 'application/json',
          'cache-control': 'no-store',
        });
        // The running build (the image's git SHA), so a deploy can check it reached every task.
        response.end(JSON.stringify({ ok, version: process.env.SERVICE_VERSION ?? 'dev' }));
        // Rejecting with nothing stops Hocuspocus's default response.
        throw null;
      }
    },

    async onAuthenticate({ token, documentName, connectionConfig }): Promise<Ctx> {
      let user: AuthUser;
      try {
        user = await verify(token);
      } catch {
        throw new Error('unauthorized');
      }
      const name = parseName(documentName);
      if (!name) throw new Error('not_found');
      const [accepted] = await db
        .select({ version: agreements.version })
        .from(agreements)
        .where(and(eq(agreements.userId, user.id), eq(agreements.version, AGREEMENT_VERSION)));
      if (!accepted) throw new Error('agreement_required');
      if (name.kind === 'notebook') {
        // Your own notebook, on a book you may read (yours, or on a board you're on). Yours to
        // write, even on a view-only board.
        if (!FEATURES.books || name.userId !== user.id) throw new Error('not_found');
        const [book] = await db
          .select({ id: books.id })
          .from(books)
          .where(
            and(
              eq(books.id, name.bookId),
              FEATURES.readingRooms ? bookReadableBy(user.id) : eq(books.ownerId, user.id),
            ),
          );
        if (!book) throw new Error('not_found');
        return { user, role: 'participant' };
      }
      const here = server.hocuspocus.documents.get(documentName)?.getConnectionsCount() ?? 0;
      const member = await resolveBoardAccess(db, name.boardId, user.id, FEATURES.readingRooms);
      if (!member) throw new Error('not_found');
      // One crowded board mustn't slow the server for every other. The host always gets in.
      if (here >= LIMITS.peoplePerBoard && member.role !== 'owner')
        throw Object.assign(new Error('board_full'), { reason: 'board_full' });
      // The server enforces view-only: a read-only connection's edits are dropped, not just hidden.
      connectionConfig.readOnly = !member.canEdit;
      return {
        user,
        role: member.role,
        viaCollection: member.collection?.id,
        canEdit: member.canEdit,
      };
    },

    // A reconnect may have missed a sharing change while offline.
    async connected({ connection, context }) {
      const ctx = context as Ctx;
      if (ctx.role === 'participant' && ctx.canEdit !== undefined)
        connection.sendStateless(
          JSON.stringify({ type: 'board.permission', canDraw: !connection.readOnly }),
        );
    },

    async beforeHandleMessage({ documentName, socketId, context, update, document }) {
      const { user, role } = context as Ctx;
      const owners = awarenessOwners.get(documentName) ?? new Map<number, string>();
      awarenessOwners.set(documentName, owners);
      checkMessage(
        update,
        { socketId, userId: user.id, isOwner: role === 'owner' },
        {
          owners,
          clock: (clientId) => document.awareness.meta.get(clientId)?.clock,
          isOpen: (id) => document.getConnections().some((c) => c.socketId === id),
        },
      );
    },

    async onLoadDocument({ documentName, document }) {
      const name = parseName(documentName);
      if (name?.kind === 'notebook') {
        const [row] = await db
          .select({ state: bookNotebooks.state })
          .from(bookNotebooks)
          .where(and(eq(bookNotebooks.bookId, name.bookId), eq(bookNotebooks.userId, name.userId)));
        if (row) Y.applyUpdate(document, row.state);
        return document;
      }
      const [row] = await db
        .select({ state: boardDocs.state })
        .from(boardDocs)
        .where(eq(boardDocs.boardId, documentName));
      if (row) Y.applyUpdate(document, row.state);
      pruneDeleted(document);
      return document;
    },

    async afterLoadDocument({ documentName, document }) {
      if (!FEATURES.recordings || parseName(documentName)?.kind !== 'board') return;
      // A session may already be running (this instance restarted, or nobody was connected when it began).
      const [running] = await db
        .select({ id: sessions.id })
        .from(sessions)
        .where(and(eq(sessions.boardId, documentName), isNull(sessions.endedAt)));
      if (running) await startRecording(documentName, running.id, document);
    },

    async onChange({ documentName, update, context }) {
      const rec = recording.get(documentName);
      // Only changes people make (a connection's context has a user), not loads or Redis relays.
      if (rec && (context as Partial<Ctx>)?.user) sessionLog.add(rec.sessionId, update);
    },

    async onStoreDocument(payload) {
      try {
        await storeDocument(payload.documentName, payload.document);
      } catch (err) {
        // A board or notebook that can't be saved: its people still have it, in memory here
        // and in their browsers, and the next save retries. Report it, then let Hocuspocus see it.
        log('save failed', {
          documentName: payload.documentName,
          errorType: err instanceof Error ? err.name : 'Error',
        });
        Sentry.captureException(err, { tags: { what: 'save' } });
        throw err;
      }
    },

    async afterUnloadDocument({ documentName }) {
      awarenessOwners.delete(documentName);
      const rec = recording.get(documentName);
      if (rec) await stopRecording(documentName, rec.sessionId);
    },
  },
  // The default is 100 MB: one message that size would stall everyone on this server.
  { maxPayload: 16 * 1024 * 1024 },
);

/** Saves a board's or notebook's whole state. */
async function storeDocument(documentName: string, document: Y.Doc) {
  const state = Y.encodeStateAsUpdate(document);
  const name = parseName(documentName);
  if (name?.kind === 'notebook') {
    await db
      .insert(bookNotebooks)
      .values({ bookId: name.bookId, userId: name.userId, state, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: [bookNotebooks.bookId, bookNotebooks.userId],
        set: { state, updatedAt: sql`now()` },
      })
      .catch((err: { code?: string }) => {
        // The book was deleted meanwhile, and its notebooks with it.
        if (err.code !== '23503') throw err;
      });
    return;
  }
  await db
    .insert(boardDocs)
    .values({ boardId: documentName, state, updatedAt: new Date() })
    .onConflictDoUpdate({ target: boardDocs.boardId, set: { state, updatedAt: sql`now()` } });
}

/* ------------------------------------------------------------------ signals from the API */

/**
 * Tell people on this server. Every server hears each signal from the API itself, so this must
 * not use Hocuspocus's `broadcastStateless`: with several servers it also repeats the message
 * to everyone on the others, whoever it was meant for ("you were removed", to a whole board).
 */
function tell(doc: Document, event: CollabEvent, to: (c: Ctx) => boolean = () => true) {
  const payload = JSON.stringify(event);
  for (const conn of doc.getConnections()) if (to(conn.context as Ctx)) conn.sendStateless(payload);
}

await sub.subscribe(
  SNAPSHOT_CHANNEL,
  PEOPLE_CHANNEL,
  ...(FEATURES.recordings ? [SESSION_CHANNEL] : []),
);
sub.on('message', (channel, raw) => {
  void (async () => {
    // Supply in-memory drawings that haven't reached the debounced database save.
    if (channel === SNAPSHOT_CHANNEL) {
      const { ids, request } = JSON.parse(raw) as { ids: string[]; request: string };
      const reply = `${SNAPSHOT_CHANNEL}:${request}`;
      for (const id of ids) {
        const doc = server.hocuspocus.documents.get(id);
        if (doc)
          await redis.publish(reply, Buffer.concat([Buffer.from(id), Y.encodeStateAsUpdate(doc)]));
      }
      await redis.publish(reply, 'done');
      return;
    }
    if (channel === PEOPLE_CHANNEL) return people(JSON.parse(raw) as PeopleSignal);
    const { boardId, event } = JSON.parse(raw) as SessionSignal;
    const doc = server.hocuspocus.documents.get(boardId);
    if (event.type === 'session.started' && doc)
      await startRecording(boardId, event.sessionId, doc);
    if (event.type === 'session.ended') await stopRecording(boardId, event.sessionId);
    if (doc) tell(doc, event);
  })().catch((err) =>
    log('signal failed', { errorType: err instanceof Error ? err.name : 'Error' }),
  );
});

/** The owner's actions on people, applied to this instance's connections. */
async function people(sig: PeopleSignal): Promise<void> {
  if (sig.action === 'settings') return people({ action: 'board-access', boardId: sig.boardId });
  if (sig.action === 'account-deleted') {
    // End the deleted person's sessions on other people's boards too.
    for (const doc of server.hocuspocus.documents.values()) {
      for (const conn of doc.getConnections()) {
        if ((conn.context as Ctx).user.id !== sig.userId) continue;
        conn.sendStateless(JSON.stringify({ type: 'board.removed' }));
        conn.close({ code: 4403, reason: 'removed' });
      }
    }
    return;
  }
  if (sig.action === 'collection' || sig.action === 'board-access') {
    // Only recheck active connections that depend on this grant. Freeze edits immediately.
    const pending: Promise<void>[] = [];
    for (const [id, doc] of server.hocuspocus.documents) {
      if (sig.boardId && sig.boardId !== id) continue;
      for (const conn of doc.getConnections()) {
        const ctx = conn.context as Ctx;
        if (ctx.role === 'owner' || (sig.userId && sig.userId !== ctx.user.id)) continue;
        if (
          sig.action === 'collection' &&
          ctx.viaCollection !== sig.collectionId &&
          !sig.userId &&
          !sig.boardId
        )
          continue;
        conn.readOnly = true;

        const revision = (ctx.revision ?? 0) + 1;
        ctx.revision = revision;
        pending.push(
          (async () => {
            const access = await resolveBoardAccess(
              db,
              id,
              ctx.user.id,
              FEATURES.readingRooms,
            ).catch(() => null);
            if (ctx.revision !== revision) return;
            if (!access) {
              conn.sendStateless(JSON.stringify({ type: 'board.removed' }));
              conn.close({ code: 4403, reason: 'removed' });
              return;
            }
            ctx.viaCollection = access.collection?.id;
            conn.readOnly = !access.canEdit;
            // A write made while permissions were being checked may have been dropped.
            // Request a fresh Yjs state vector when editing resumes.
            if (access.canEdit)
              conn.send(
                new OutgoingMessage(doc.name)
                  .createSyncMessage()
                  .writeFirstSyncStepFor(doc)
                  .toUint8Array(),
              );
            if (ctx.canEdit === access.canEdit) return;
            ctx.canEdit = access.canEdit;
            conn.sendStateless(
              JSON.stringify({ type: 'board.settings', everyoneCanDraw: !conn.readOnly }),
            );
          })(),
        );
      }
    }
    await Promise.all(pending);
    return;
  }
  const doc = server.hocuspocus.documents.get(sig.boardId);
  if (!doc) return;
  if (sig.action === 'cloning')
    tell(doc, { type: 'board.cloning', allowCloning: sig.allowCloning });
  if (FEATURES.audioCalls && sig.action === 'mute')
    tell(doc, { type: 'call.muted' }, (c) =>
      sig.userId === 'everyone' ? c.role !== 'owner' : c.user.id === sig.userId,
    );
  if (sig.action === 'remove') {
    // Tell them first: closing the document doesn't close the shared socket, so their app
    // wouldn't otherwise know. Any reconnect is refused (no longer a member).
    tell(doc, { type: 'board.removed' }, (c) => c.user.id === sig.userId);
    for (const conn of doc.getConnections())
      if ((conn.context as Ctx).user.id === sig.userId)
        conn.close({ code: 4403, reason: 'removed' });
  }
  if (sig.action === 'deleted') {
    // Everyone, owner included (another tab): the board is gone. Reconnects are refused.
    tell(doc, { type: 'board.removed' });
    for (const conn of doc.getConnections()) conn.close({ code: 4403, reason: 'deleted' });
  }
}

await server.listen();
log('collab listening', { port: env.COLLAB_PORT });

let stopping = false;
for (const sig of ['SIGTERM', 'SIGINT'] as const)
  process.on(sig, () => {
    if (stopping) return;
    stopping = true;
    log('shutting down');
    void (async () => {
      // Stores every open document, then closes sockets (clients reconnect to another task).
      await server.destroy();
      clearInterval(flusher);
      clearInterval(heartbeat);
      await sessionLog.flush();
      sub.disconnect();
      redis.disconnect();
      await close();
      process.exit(0);
    })();
  });
