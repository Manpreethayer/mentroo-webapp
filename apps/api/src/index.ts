// Error reports start before anything else runs.
import './sentry';
import { createTokenVerifier } from '@mentroo/auth';
import { createDb, sql } from '@mentroo/db';
import { AGREEMENT_VERSION, FEATURES } from '@mentroo/shared';
import * as Sentry from '@sentry/node';
import closeWithGrace from 'close-with-grace';
import { Redis } from 'ioredis';
import { buildApp } from './app';
import { cleanUp } from './cleanup';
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
  FEATURES.audioCalls && config.CLOUDFLARE_SFU_APP_ID && config.CLOUDFLARE_SFU_APP_SECRET
    ? createBoardMedia(
        createCloudflareSfu({
          appId: config.CLOUDFLARE_SFU_APP_ID,
          appSecret: config.CLOUDFLARE_SFU_APP_SECRET,
        }),
        redis,
      )
    : null;
const turn =
  FEATURES.audioCalls && config.CLOUDFLARE_TURN_KEY_ID && config.CLOUDFLARE_TURN_API_TOKEN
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
  signInState: async (userId) => {
    const [row] = await db.execute<{ accepted: boolean }>(sql`
      select exists(select 1 from public.agreements where user_id = ${userId}
        and version = ${AGREEMENT_VERSION}) as accepted
      from auth.users where id = ${userId}`);
    return !row ? 'missing' : row.accepted ? 'accepted' : 'pending';
  },
  // Supabase Auth's users live in the same database; its other tables follow by cascade.
  deleteSignIn: async (userId) => {
    await db.execute(sql`delete from auth.users where id = ${userId}`);
  },
});
if (FEATURES.audioCalls && !media)
  app.log.warn('CLOUDFLARE_SFU_APP_ID/SECRET not set: boards work, calls are off');

const sweeper = setInterval(() => {
  cleanUp({ db, redis, storage, config })
    .then((done) => {
      if (done && Object.values(done).some(Boolean)) app.log.info(done, 'cleaned up');
    })
    .catch((err) => {
      app.log.error({ err }, 'cleanup failed');
      Sentry.captureException(err, { tags: { job: 'cleanup' } });
    });
}, 60_000);

closeWithGrace({ delay: 10_000 }, async ({ err }) => {
  if (err) app.log.error({ err }, 'shutting down after error');
  clearInterval(sweeper);
  await app.close();
  redis.disconnect();
  await close();
});

await app.listen({ host: '0.0.0.0', port: config.API_PORT });
