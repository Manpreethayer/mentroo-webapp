import { createHash, randomUUID } from 'node:crypto';
import { inArray, pageDrafts, publicPages, sql } from '@mentroo/db';
import { type LinkPreview, type LinkThumbnail, type PageLink, PageUrl } from '@mentroo/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { currentUser } from './access';
import { type AppDeps, HttpError } from './app';
import { fetchLinkPreview, optimizeThumbnail } from './link-preview';

type ImageDeps = Pick<AppDeps, 'redis' | 'storage' | 'db'> & {
  config: Pick<AppDeps['config'], 'S3_BUCKET_FILES'>;
};
const queue = 'mentroo:page-images:check';
const gracePeriod = 24 * 60 * 60 * 1000;
const key = (owner: string, id: string) => `pages/${owner}/${id}.webp`;
const ids = (data: unknown) =>
  new Set(
    (data as { links?: PageLink[] } | null)?.links?.flatMap((l) =>
      l.thumbnail ? [l.thumbnail] : [],
    ) ?? [],
  );

export async function thumbnailUrls(
  { storage, config }: ImageDeps,
  owner: string,
  links: PageLink[],
  lifetime = 300,
) {
  const entries = await Promise.all(
    [...ids({ links })].map(
      async (id) =>
        [
          id,
          await storage.signedUrl(config.S3_BUCKET_FILES, key(owner, id), lifetime, {
            stableFor: lifetime / 2,
          }),
        ] as const,
    ),
  );
  return Object.fromEntries(entries);
}

// Drafts and publications have independent lifetimes. A replaced thumbnail can
// still be live. Recheck both after a grace period, including cancelled uploads.
export async function queueUnusedImages(
  { redis }: ImageDeps,
  owner: string,
  before: unknown,
  next?: PageLink[],
) {
  const kept = ids({ links: next });
  const removed = [...ids(before)].filter((id) => !kept.has(id));
  if (removed.length)
    await redis.zadd(
      queue,
      ...removed.flatMap((id) => [Date.now() + gracePeriod, `${owner}/${id}`]),
    );
}

export async function cleanPageImages({ db, redis, storage, config }: ImageDeps, now = Date.now()) {
  const due = await redis.zrangebyscore(queue, 0, now, 'LIMIT', 0, 100);
  if (!due.length) return 0;
  // Two indexed reads per batch. Avoid loading draft photos and unrelated profile data.
  const owners = [...new Set(due.map((entry) => entry.split('/')[0] as string))];
  const [drafts, pages] = await Promise.all([
    db
      .select({ owner: pageDrafts.ownerId, links: sql<PageLink[]>`${pageDrafts.data}->'links'` })
      .from(pageDrafts)
      .where(inArray(pageDrafts.ownerId, owners)),
    db
      .select({ owner: publicPages.ownerId, links: sql<PageLink[]>`${publicPages.data}->'links'` })
      .from(publicPages)
      .where(inArray(publicPages.ownerId, owners)),
  ]);
  const keep = new Set(
    [...drafts, ...pages].flatMap((row) => [...ids(row)].map((id) => `${row.owner}/${id}`)),
  );
  let count = 0;
  for (const entry of due) {
    const [owner, id] = entry.split('/');
    if (!owner || !id) continue;
    if (!keep.has(entry)) {
      await storage.delete(config.S3_BUCKET_FILES, key(owner, id));
      count++;
    }
    await redis.zrem(queue, entry);
  }
  return count;
}

export const pageImageRoutes: FastifyPluginAsyncZod = async (app) => {
  const { storage, config, redis } = app.deps;
  async function store(owner: string, bytes: Buffer): Promise<LinkThumbnail> {
    const id = randomUUID();
    await redis.zadd(queue, Date.now() + gracePeriod, `${owner}/${id}`);
    const path = key(owner, id);
    await storage.put(config.S3_BUCKET_FILES, path, bytes, 'image/webp');
    return { id, url: await storage.signedUrl(config.S3_BUCKET_FILES, path, 3600) };
  }
  const auth = {
    onRequest: app.authenticate,
    config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
  };
  app.post(
    '/me/page/preview',
    { ...auth, schema: { body: z.object({ url: PageUrl }) } },
    async (req, reply): Promise<LinkPreview> => {
      const owner = currentUser(req).id;
      reply.header('Cache-Control', 'private, no-store');
      const url = new URL(req.body.url);
      url.hash = '';
      const cacheKey = `mentroo:preview:${owner}:${createHash('sha256').update(url.href).digest('hex')}`;
      const cached = await redis.get(cacheKey);
      if (cached) return JSON.parse(cached);
      const result = await fetchLinkPreview(url.href).catch(() => null);
      if (!result) return {};
      const { title, description, thumbnail } = result;
      const image = thumbnail ? await store(owner, thumbnail).catch(() => undefined) : undefined;
      const preview = { title, description, image };
      await redis.set(cacheKey, JSON.stringify(preview), 'EX', 600);
      return preview;
    },
  );
  app.post('/me/page/thumbnail', { ...auth, bodyLimit: 8 * 1024 * 1024 }, async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const bytes = Buffer.isBuffer(req.body)
      ? await optimizeThumbnail(req.body).catch(() => null)
      : null;
    if (!bytes)
      throw new HttpError(
        400,
        'invalid_image',
        'Choose a valid JPG, PNG, WebP or GIF up to 8 MB and 32 megapixels.',
      );
    return store(currentUser(req).id, bytes);
  });
};
