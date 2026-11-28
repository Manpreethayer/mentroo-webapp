import { createTokenVerifier } from '@mentroo/auth';
import { and, boards, createDb, eq, isNotNull, isNull, lt, sessions, sql } from '@mentroo/db';
import { SESSION_CHANNEL, type SessionSignal } from '@mentroo/shared';
import closeWithGrace from 'close-with-grace';
import { Redis } from 'ioredis';
import { buildApp } from './app';
import { loadConfig } from './config';
import { createInvites } from './invite';
import { createBoardMedia } from './media';
import { createCloudflareSfu } from './sfu';
import { createStorage } from './storage';
import { createCloudflareTurn, stunOnly } from './turn';

const config = loadConfig();
const { db, ping, close } = createDb(config.DATABASE_URL, { max: 10 });
const redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: 2 });

const media =
  config.CLOUDFLARE_SFU_APP_ID && config.CLOUDFLARE_SFU_APP_SECRET
    ? createBoardMedia(
        createCloudflareSfu({
          appId: config.CLOUDFLARE_SFU_APP_ID,
          appSecret: config.CLOUDFLARE_SFU_APP_SECRET,
        }),
        redis,
      )
    : null;
const turn =
  config.CLOUDFLARE_TURN_KEY_ID && config.CLOUDFLARE_TURN_API_TOKEN
    ? createCloudflareTurn({
        keyId: config.CLOUDFLARE_TURN_KEY_ID,
        apiToken: config.CLOUDFLARE_TURN_API_TOKEN,
      })
    : stunOnly;

const storage = createStorage(config);
const app = await buildApp({
  config,
  db,
  dbPing: ping,
  redis,
  verifyToken: createTokenVerifier({
    supabaseUrl: config.SUPABASE_URL,
    jwtSecret: config.SUPABASE_JWT_SECRET,
  }),
  invites: createInvites(config.INVITE_SECRET),
  storage,
  turn,
  media,
});
if (!media) app.log.warn('CLOUDFLARE_SFU_APP_ID/SECRET not set: boards work, calls are off');

/**
 * Housekeeping, once a minute on every instance (each step is safe to run twice):
 * end guests' sessions that ran past their limit, and delete guest boards that expired.
 */
async function sweep() {
  const overdue = await db
    .update(sessions)
    .set({ endedAt: sql`now()` })
    .where(
      and(isNull(sessions.endedAt), isNotNull(sessions.endsAt), lt(sessions.endsAt, new Date())),
    )
    .returning({ id: sessions.id, boardId: sessions.boardId });
  for (const l of overdue) {
    const signal: SessionSignal = {
      boardId: l.boardId,
      event: { type: 'session.ended', sessionId: l.id },
    };
    await redis.publish(SESSION_CHANNEL, JSON.stringify(signal));
  }
  const expired = await db
    .select({ id: boards.id })
    .from(boards)
    .where(and(isNotNull(boards.expiresAt), lt(boards.expiresAt, new Date())))
    .limit(50);
  for (const b of expired) {
    await storage.deletePrefix(config.S3_BUCKET_FILES, `boards/${b.id}/`);
    await storage.deletePrefix(config.S3_BUCKET_RECORDINGS, `boards/${b.id}/`);
    await db.delete(boards).where(eq(boards.id, b.id));
    app.log.info({ boardId: b.id }, 'deleted expired guest board');
  }
}
const sweeper = setInterval(() => {
  sweep().catch((err) => app.log.error({ err }, 'sweep failed'));
}, 60_000);

closeWithGrace({ delay: 10_000 }, async ({ err }) => {
  if (err) app.log.error({ err }, 'shutting down after error');
  clearInterval(sweeper);
  await app.close();
  redis.disconnect();
  await close();
});

await app.listen({ host: '0.0.0.0', port: config.API_PORT });
