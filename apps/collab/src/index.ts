import { Redis as RedisExtension } from '@hocuspocus/extension-redis';
import { type Document, type Extension, OutgoingMessage, Server } from '@hocuspocus/server';
import { type AuthUser, createTokenVerifier } from '@mentroo/auth';
import {
  and,
  boardDocs,
  boardMembers,
  boards,
  createDb,
  eq,
  isNull,
  notebooks,
  sessions,
  sessionUpdates,
  sql,
} from '@mentroo/db';
import {
  type CollabEvent,
  LIMITS,
  LIVE,
  PEOPLE_CHANNEL,
  type PeopleSignal,
  SESSION_CHANNEL,
  type SessionSignal,
} from '@mentroo/shared';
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

const { db, close } = createDb(env.DATABASE_URL, { max: 5 });
const verify = createTokenVerifier({
  supabaseUrl: env.SUPABASE_URL,
  jwtSecret: env.SUPABASE_JWT_SECRET,
});
const redis = new Redis(env.REDIS_URL);
const sub = new Redis(env.REDIS_URL);

interface Ctx {
  user: AuthUser;
  role: 'owner' | 'participant';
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
    log('session changes dropped', { sessionId, err: String(err) });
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
  markLive().catch((err) => log('live mark failed', { err: String(err) }));
}, 60_000);

/** Which connection set each awareness client id, per board (see messages.ts). */
const awarenessOwners = new Map<string, Map<number, string>>();

/* ------------------------------------------------------------------ server */

const extensions: Extension[] = [];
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
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end('{"ok":true}');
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
      // Your own notebook, and only yours.
      if (name.kind === 'notebook' && name.userId !== user.id) throw new Error('not_found');
      const here = server.hocuspocus.documents.get(documentName)?.getConnectionsCount() ?? 0;
      const [member] = await db
        .select({ role: boardMembers.role, everyoneCanDraw: boards.everyoneCanDraw })
        .from(boardMembers)
        .innerJoin(boards, eq(boards.id, boardMembers.boardId))
        .where(
          and(
            eq(boardMembers.boardId, name.boardId),
            eq(boardMembers.userId, user.id),
            isNull(boards.archivedAt),
          ),
        );
      if (!member) throw new Error('not_found');
      // A notebook is yours to write, even on a view-only board.
      if (name.kind === 'notebook') return { user, role: member.role };
      // One crowded board mustn't slow the server for every other. The host always gets in.
      if (here >= LIMITS.peoplePerBoard && member.role !== 'owner')
        throw Object.assign(new Error('board_full'), { reason: 'board_full' });
      // The server enforces view-only: a read-only connection's edits are dropped, not just hidden.
      connectionConfig.readOnly = member.role !== 'owner' && !member.everyoneCanDraw;
      return { user, role: member.role };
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
          .select({ state: notebooks.state })
          .from(notebooks)
          .where(and(eq(notebooks.boardId, name.boardId), eq(notebooks.userId, name.userId)));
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
      if (parseName(documentName)?.kind !== 'board') return;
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

    async onStoreDocument({ documentName, document }) {
      const state = Y.encodeStateAsUpdate(document);
      const name = parseName(documentName);
      if (name?.kind === 'notebook') {
        await db
          .insert(notebooks)
          .values({ boardId: name.boardId, userId: name.userId, state, updatedAt: new Date() })
          .onConflictDoUpdate({
            target: [notebooks.boardId, notebooks.userId],
            set: { state, updatedAt: sql`now()` },
          })
          .catch((err: { code?: string }) => {
            // The board was erased meanwhile, and its notebooks with it.
            if (err.code !== '23503') throw err;
          });
        return;
      }
      await db
        .insert(boardDocs)
        .values({ boardId: documentName, state, updatedAt: new Date() })
        .onConflictDoUpdate({ target: boardDocs.boardId, set: { state, updatedAt: sql`now()` } });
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

await sub.subscribe(SESSION_CHANNEL, PEOPLE_CHANNEL);
sub.on('message', (channel, raw) => {
  void (async () => {
    if (channel === PEOPLE_CHANNEL) return people(JSON.parse(raw) as PeopleSignal);
    const { boardId, event } = JSON.parse(raw) as SessionSignal;
    const doc = server.hocuspocus.documents.get(boardId);
    if (event.type === 'session.started' && doc)
      await startRecording(boardId, event.sessionId, doc);
    if (event.type === 'session.ended') await stopRecording(boardId, event.sessionId);
    if (doc) tell(doc, event);
  })().catch((err) => log('signal failed', { err: String(err) }));
});

/** Shut the notebooks open on a board (one person's, or everyone's). */
function closeNotebooks(boardId: string, userId?: string) {
  for (const [name, doc] of server.hocuspocus.documents) {
    const n = parseName(name);
    if (n?.kind !== 'notebook' || n.boardId !== boardId || (userId && n.userId !== userId))
      continue;
    for (const conn of doc.getConnections()) conn.close({ code: 4403, reason: 'removed' });
  }
}

/** The owner's actions on people, applied to this instance's connections. */
function people(sig: PeopleSignal) {
  if (sig.action === 'remove') closeNotebooks(sig.boardId, sig.userId);
  if (sig.action === 'deleted') closeNotebooks(sig.boardId);
  const doc = server.hocuspocus.documents.get(sig.boardId);
  if (!doc) return;
  if (sig.action === 'mute')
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
  if (sig.action === 'settings') {
    for (const conn of doc.getConnections()) {
      if ((conn.context as Ctx).role === 'owner') continue;
      conn.readOnly = !sig.everyoneCanDraw;
      // An edit someone made just as drawing was turned off was dropped here but kept on their
      // device, and Yjs would then hold back everything they draw after it. Asking for what we
      // are missing brings both sides back in step.
      if (sig.everyoneCanDraw)
        conn.send(
          new OutgoingMessage(doc.name)
            .createSyncMessage()
            .writeFirstSyncStepFor(doc)
            .toUint8Array(),
        );
    }
    tell(doc, { type: 'board.settings', everyoneCanDraw: sig.everyoneCanDraw });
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
