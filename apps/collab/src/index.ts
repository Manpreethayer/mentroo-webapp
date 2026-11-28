import { Redis as RedisExtension } from '@hocuspocus/extension-redis';
import { type Extension, OutgoingMessage, Server } from '@hocuspocus/server';
import { type AuthUser, createTokenVerifier } from '@mentroo/auth';
import {
  and,
  boardDocs,
  boardMembers,
  boards,
  createDb,
  eq,
  isNull,
  sessions,
  sessionUpdates,
  sql,
} from '@mentroo/db';
import {
  type CollabEvent,
  PEOPLE_CHANNEL,
  type PeopleSignal,
  SESSION_CHANNEL,
  type SessionSignal,
} from '@mentroo/shared';
import { Redis } from 'ioredis';
import * as decoding from 'lib0/decoding';
import * as Y from 'yjs';
import { z } from 'zod';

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
 * replay. Updates are buffered and written in batches (never one query per keystroke: the
 * Grinzu session about pool saturation).
 */
const recording = new Map<string, { sessionId: string }>();
let buffer: { sessionId: string; at: Date; update: Uint8Array }[] = [];

async function flush() {
  if (!buffer.length) return;
  const batch = buffer;
  buffer = [];
  try {
    await db.insert(sessionUpdates).values(batch);
  } catch (err) {
    log('session updates write failed', { err: String(err), count: batch.length });
    // Put them back once; a second failure drops them rather than growing without bound.
    if (buffer.length < 50_000) buffer = batch.concat(buffer);
  }
}
const flusher = setInterval(() => void flush(), 1000);

async function startRecording(boardId: string, sessionId: string, doc: Y.Doc) {
  if (recording.get(boardId)?.sessionId === sessionId) return;
  recording.set(boardId, { sessionId });
  // First instance to get here records the starting point; later ones change nothing.
  await db
    .update(sessions)
    .set({ startState: Y.encodeStateAsUpdate(doc) })
    .where(and(eq(sessions.id, sessionId), isNull(sessions.startState)));
  log('recording session', { boardId, sessionId });
}

async function stopRecording(boardId: string, sessionId: string) {
  if (recording.get(boardId)?.sessionId !== sessionId) return;
  await flush();
  recording.delete(boardId);
  log('stopped recording', { boardId, sessionId });
}

/* ------------------------------------------------------------------ message checks */

/** Hocuspocus message types we look at (see MessageType in @hocuspocus/server). */
const AWARENESS = 1;
const BROADCAST_STATELESS = 6;

/** Which connection owns each awareness client id, per board. */
const awarenessOwners = new Map<string, Map<number, string>>();

/**
 * Hocuspocus trusts clients more than we can:
 * - a client's BroadcastStateless message is relayed to everyone, so anyone could fake
 *   "you were removed" or "you were muted". Only this server sends those; clients can't.
 * - awareness updates can carry any client id and any name. Each connection may only set
 *   state for its own client ids, as its signed-in user, with its real role (the host's
 *   crown). Clients also echo other people's states back; that's allowed as long as it's
 *   nothing newer than what the server already has, so it can't change anything.
 * A message that breaks this closes the connection.
 */
function checkMessage(
  documentName: string,
  socketId: string,
  ctx: Ctx,
  data: Uint8Array,
  serverClock: (clientId: number) => number | undefined,
  isOpen: (socketId: string) => boolean,
) {
  const d = decoding.createDecoder(data);
  decoding.readVarString(d);
  const type = decoding.readVarUint(d);
  if (type === BROADCAST_STATELESS) throw new Error('forbidden: broadcast');
  if (type !== AWARENESS) return;
  const update = decoding.createDecoder(decoding.readVarUint8Array(d));
  const owners = awarenessOwners.get(documentName) ?? new Map<number, string>();
  awarenessOwners.set(documentName, owners);
  const count = decoding.readVarUint(update);
  for (let i = 0; i < count; i++) {
    const clientId = decoding.readVarUint(update);
    const clock = decoding.readVarUint(update);
    const state = JSON.parse(decoding.readVarString(update)) as {
      user?: { id?: unknown; owner?: unknown };
    } | null;
    // An echo of what the server already has changes nothing (Yjs keeps the newer clock).
    const current = serverClock(clientId);
    if (current !== undefined && clock <= current) continue;
    const owner = owners.get(clientId);
    if (owner && owner !== socketId && isOpen(owner)) throw new Error('forbidden: awareness id');
    owners.set(clientId, socketId);
    if (
      state?.user &&
      (state.user.id !== ctx.user.id || state.user.owner !== (ctx.role === 'owner'))
    )
      throw new Error('forbidden: awareness user');
  }
}

/* ------------------------------------------------------------------ server */

const extensions: Extension[] = [];
if (env.COLLAB_REDIS_SYNC === 'true')
  extensions.push(new RedisExtension({ createClient: () => new Redis(env.REDIS_URL) }));

const server = new Server({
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
    if (!z.uuid().safeParse(documentName).success) throw new Error('not_found');
    const [member] = await db
      .select({ role: boardMembers.role, everyoneCanDraw: boards.everyoneCanDraw })
      .from(boardMembers)
      .innerJoin(boards, eq(boards.id, boardMembers.boardId))
      .where(and(eq(boardMembers.boardId, documentName), eq(boardMembers.userId, user.id)));
    if (!member) throw new Error('not_found');
    // The server enforces view-only: a read-only connection's edits are dropped, not just hidden.
    connectionConfig.readOnly = member.role !== 'owner' && !member.everyoneCanDraw;
    return { user, role: member.role };
  },

  async beforeHandleMessage({ documentName, socketId, context, update, document }) {
    checkMessage(
      documentName,
      socketId,
      context as Ctx,
      update,
      (clientId) => document.awareness.meta.get(clientId)?.clock,
      (id) => [...document.getConnections()].some((c) => c.socketId === id),
    );
  },

  async onLoadDocument({ documentName, document }) {
    const [row] = await db
      .select({ state: boardDocs.state })
      .from(boardDocs)
      .where(eq(boardDocs.boardId, documentName));
    if (row) Y.applyUpdate(document, row.state);
    return document;
  },

  async afterLoadDocument({ documentName, document }) {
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
    if (rec && (context as Partial<Ctx>)?.user)
      buffer.push({ sessionId: rec.sessionId, at: new Date(), update });
  },

  async onStoreDocument({ documentName, document }) {
    const state = Y.encodeStateAsUpdate(document);
    await db
      .insert(boardDocs)
      .values({ boardId: documentName, state, updatedAt: new Date() })
      .onConflictDoUpdate({ target: boardDocs.boardId, set: { state, updatedAt: sql`now()` } });
    await db.update(boards).set({ updatedAt: new Date() }).where(eq(boards.id, documentName));
  },

  async afterUnloadDocument({ documentName }) {
    awarenessOwners.delete(documentName);
    const rec = recording.get(documentName);
    if (rec) await stopRecording(documentName, rec.sessionId);
  },
});

/* ------------------------------------------------------------------ signals from the API */

await sub.subscribe(SESSION_CHANNEL, PEOPLE_CHANNEL);
sub.on('message', (channel, raw) => {
  void (async () => {
    if (channel === PEOPLE_CHANNEL) return people(JSON.parse(raw) as PeopleSignal);
    const { boardId, event } = JSON.parse(raw) as SessionSignal;
    const doc = server.hocuspocus.documents.get(boardId);
    if (event.type === 'session.started' && doc)
      await startRecording(boardId, event.sessionId, doc);
    if (event.type === 'session.ended') await stopRecording(boardId, event.sessionId);
    doc?.broadcastStateless(JSON.stringify(event satisfies CollabEvent));
  })().catch((err) => log('signal failed', { err: String(err) }));
});

/** The owner's actions on people, applied to this instance's connections. */
function people(sig: PeopleSignal) {
  const doc = server.hocuspocus.documents.get(sig.boardId);
  if (!doc) return;
  const send = (event: CollabEvent, to: (c: Ctx) => boolean) =>
    doc.broadcastStateless(JSON.stringify(event), (conn) => to(conn.context as Ctx));
  if (sig.action === 'mute')
    send({ type: 'call.muted' }, (c) =>
      sig.userId === 'everyone' ? c.role !== 'owner' : c.user.id === sig.userId,
    );
  if (sig.action === 'remove') {
    // Tell them first: closing the document doesn't close the shared socket, so their app
    // wouldn't otherwise know. Any reconnect is refused (no longer a member).
    send({ type: 'board.removed' }, (c) => c.user.id === sig.userId);
    for (const conn of doc.getConnections())
      if ((conn.context as Ctx).user.id === sig.userId)
        conn.close({ code: 4403, reason: 'removed' });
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
    send({ type: 'board.settings', everyoneCanDraw: sig.everyoneCanDraw }, () => true);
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
      await flush();
      sub.disconnect();
      redis.disconnect();
      await close();
      process.exit(0);
    })();
  });
