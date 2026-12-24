import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { authPlugin, type TokenVerifier } from '@mentroo/auth';
import { createReadinessCheck, type Db } from '@mentroo/db';
import { FEATURES, LIMITS } from '@mentroo/shared';
import * as Sentry from '@sentry/node';
import Fastify, { type FastifyServerOptions } from 'fastify';
import {
  hasZodFastifySchemaValidationErrors,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import type { Redis } from 'ioredis';
import type { Config } from './config';
import type { Invites } from './invite';
import type { BoardMedia } from './media';
import { claimInvitations } from './members';
import { boardRoutes } from './routes/boards';
import { bookRoutes } from './routes/books';
import { collectionRoutes } from './routes/collections';
import { copyRoutes } from './routes/copies';
import { fileRoutes } from './routes/files';
import { invitationRoutes } from './routes/invitations';
import { meRoutes } from './routes/me';
import { mediaRoutes } from './routes/media';
import { pageRoutes } from './routes/pages';
import { recentRoutes } from './routes/recents';
import { sessionRoutes } from './routes/sessions';
import type { Storage } from './storage';
import type { TurnIssuer } from './turn';

export interface AppDeps {
  config: Config;
  db: Db;
  dbPing: () => Promise<void>;
  redis: Redis;
  verifyToken: TokenVerifier;
  signInState: (userId: string) => Promise<'missing' | 'pending' | 'accepted'>;
  invites: Invites;
  storage: Storage;
  turn: TurnIssuer;
  /** Removes a user from Supabase Auth, so they can't sign in again. */
  deleteSignIn: (userId: string) => Promise<void>;
  /** Null when the SFU isn't configured: boards work, calls don't. */
  media: BoardMedia | null;
}

declare module 'fastify' {
  interface FastifyInstance {
    deps: AppDeps;
  }
}

/** Raised by route handlers; becomes `{ statusCode, error, message }`. */
export class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function buildApp(deps: AppDeps, opts: FastifyServerOptions = {}) {
  const { config } = deps;
  const app = Fastify({
    logger: {
      level: config.NODE_ENV === 'test' ? 'silent' : 'info',
      // Keep the route template rather than user-supplied paths, filters or tokens.
      serializers: {
        req: (req) => ({ method: req.method, route: req.routeOptions?.url, ip: req.ip }),
        err: (error) => ({
          type: error instanceof Error ? error.name : 'Error',
          message: 'Details withheld',
          stack: '',
        }),
      },
      redact: ['req.headers.authorization', 'req.headers.cookie'],
      ...(config.NODE_ENV === 'development' && {
        transport: { target: 'pino-pretty', options: { translateTime: 'SYS:HH:MM:ss' } },
      }),
    },
    // Behind one ALB hop when hosted.
    trustProxy: (_address: string, hop: number) => hop < 1,
    bodyLimit: 1024 * 1024,
    ...opts,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorate('deps', deps);

  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(cors, {
    origin: [
      config.WEB_URL,
      ...(config.NODE_ENV === 'development' ? [/^http:\/\/127\.0\.0\.1:\d+$/] : []),
    ],
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
    exposedHeaders: ['x-server-time'],
    maxAge: 600,
  });
  // The server's clock, so browsers can line things up with it (recording offsets, timers)
  // even when their own clock is minutes off.
  app.addHook('onSend', async (_req, reply) => {
    reply.header('x-server-time', String(Date.now()));
  });
  await app.register(rateLimit, {
    max: 300,
    timeWindow: '1 minute',
    redis: deps.redis,
    // Per person, not per address: a whole class or office can share one. It runs after sign-in
    // is checked, so the id can't be made up.
    hook: 'preHandler',
    keyGenerator: (req) => req.user?.id ?? req.ip,
  });
  await app.register(authPlugin, { verifyToken: deps.verifyToken });

  // Binary uploads (images, audio chunks) arrive as raw bodies.
  app.addContentTypeParser(
    /^(image|audio)\/.+/,
    { parseAs: 'buffer', bodyLimit: LIMITS.imageBytes + 1024 },
    (_req, body, done) => done(null, body),
  );

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof HttpError) {
      return reply
        .code(err.statusCode)
        .send({ statusCode: err.statusCode, error: err.code, message: err.message });
    }
    if (hasZodFastifySchemaValidationErrors(err)) {
      return reply
        .code(400)
        .send({ statusCode: 400, error: 'bad_request', message: 'Some fields are invalid.' });
    }
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    if (status >= 500) {
      req.log.error({ err }, 'request failed');
      // The route's pattern (/boards/:id), never the URL itself, and the person's id at most.
      Sentry.withScope((scope) => {
        scope.setTag('route', req.routeOptions.url ?? 'unknown');
        scope.setTag('method', req.method);
        if (req.user) scope.setUser({ id: req.user.id });
        Sentry.captureException(err);
      });
    }
    return reply.code(status).send({
      statusCode: status,
      error: status >= 500 ? 'internal' : 'bad_request',
      message: status >= 500 ? 'Something went wrong.' : (err as Error).message,
    });
  });

  // The running build (the image's git SHA), so a deploy can check it reached every task.
  const version = process.env.SERVICE_VERSION ?? 'dev';
  // Load balancers share an IP and must never spend a user's request budget.
  // Liveness must also work when the rate limiter's Redis store is unavailable.
  const probe = { config: { rateLimit: false as const } };
  const ready = createReadinessCheck(() => Promise.all([deps.dbPing(), deps.redis.ping()]));
  app.get('/healthz', probe, async () => ({ ok: true, version }));
  app.get('/readyz', probe, async (_req, reply) => {
    reply.header('cache-control', 'no-store');
    const ok = deps.redis.status === 'ready' && (await ready());
    return reply.code(ok ? 200 : 503).send({ ok, version });
  });

  await app.register(
    async (v1) => {
      const entryPoints = new Set([
        '/v1/me',
        '/v1/boards',
        '/v1/collections',
        '/v1/boards/:id',
        '/v1/collections/:id',
      ]);
      v1.addHook('preHandler', async (req) => {
        // A signed token may outlive the account. Reject it before claiming
        // invitations or allowing any operation, including restoring a board.
        const url = req.routeOptions.url ?? '';
        if (req.user) {
          const state = await deps.signInState(req.user.id);
          if (state === 'missing') throw new HttpError(401, 'unauthorized', 'Sign in to continue.');
          // Declining updated terms must never prevent erasure.
          if (
            state === 'pending' &&
            url !== '/v1/me/agreement' &&
            !(url === '/v1/me' && req.method === 'DELETE')
          )
            throw new HttpError(403, 'agreement_required', 'Review the current terms to continue.');
        }
        if (req.user && ((req.method === 'GET' && entryPoints.has(url)) || url.endsWith('/join')))
          await claimInvitations(deps, req.user);
      });
      await v1.register(invitationRoutes);
      await v1.register(meRoutes);
      await v1.register(pageRoutes);
      await v1.register(boardRoutes);
      await v1.register(collectionRoutes);
      await v1.register(copyRoutes);
      if (FEATURES.recordings) await v1.register(sessionRoutes);
      await v1.register(fileRoutes);
      if (FEATURES.books) await v1.register(bookRoutes);
      await v1.register(recentRoutes);
      if (FEATURES.audioCalls) await v1.register(mediaRoutes);
    },
    { prefix: '/v1' },
  );

  return app;
}
