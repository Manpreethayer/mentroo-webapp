import { randomUUID } from 'node:crypto';
import {
  and,
  asc,
  boardDocs,
  boardFiles,
  boardMembers,
  boards,
  collectionMembers,
  collections,
  type Db,
  eq,
  inArray,
  isNotNull,
  isNull,
  or,
  resolveBoardAccess,
} from '@mentroo/db';
import { BoardTitleBody, PageHandle, SNAPSHOT_CHANNEL, Uuid } from '@mentroo/shared';
import { copyDrawing } from '@mentroo/shared/constants';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { Redis } from 'ioredis';
import * as Y from 'yjs';
import { z } from 'zod';
import { currentUser, ensureProfile } from '../access';
import { HttpError } from '../app';
import { publicCopySources } from './pages';

// A private response channel lives only for this request. Combine updates across
// replicas and the persisted state so a just-drawn stroke survives duplication.
async function liveStates(redis: Redis, ids: string[]) {
  const states = new Map<string, Uint8Array[]>();
  if (!ids.length) return states;
  const request = randomUUID();
  const sub = redis.duplicate();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    let complete = 0;
    let servers = Infinity;
    let finish!: () => void;
    const done = new Promise<void>((resolve) => {
      finish = resolve;
    });
    sub.on('messageBuffer', (_channel: Buffer, data: Buffer) => {
      if (data.length === 4) {
        if (++complete >= servers) finish();
        return;
      }
      const id = data.toString('ascii', 0, 36);
      const updates = states.get(id) ?? [];
      updates.push(data.subarray(36));
      states.set(id, updates);
    });
    await sub.subscribe(`${SNAPSHOT_CHANNEL}:${request}`);
    servers = await redis.publish(SNAPSHOT_CHANNEL, JSON.stringify({ ids, request }));
    if (complete < servers)
      await Promise.race([
        done,
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new HttpError(503, 'busy', 'Could not sync the drawing. Try again.')),
            5000,
          );
        }),
      ]);
    return states;
  } finally {
    clearTimeout(timer);
    sub.disconnect();
  }
}

type Kind = 'boards' | 'collections';
async function sources(db: Pick<Db, 'select'>, kind: Kind, id: string, userId: string) {
  const denied = new HttpError(403, 'cloning_disabled', 'The owner hasn’t enabled cloning.');
  if (kind === 'boards') {
    const access = await resolveBoardAccess(db, id, userId, false);
    if (!access) throw new HttpError(404, 'not_found', 'Board unavailable.');
    if (access.role !== 'owner' && !access.board.allowCloning) throw denied;
    return [access.board];
  }
  const [folder] = await db
    .select({ owner: collections.ownerId, enabled: collections.allowCloning })
    .from(collections)
    .leftJoin(
      collectionMembers,
      and(eq(collectionMembers.collectionId, collections.id), eq(collectionMembers.userId, userId)),
    )
    .where(
      and(
        eq(collections.id, id),
        or(eq(collections.ownerId, userId), isNotNull(collectionMembers.userId)),
      ),
    );
  if (!folder) throw new HttpError(404, 'not_found', 'Collection unavailable.');
  if (folder.owner !== userId && !folder.enabled) throw denied;
  return db
    .select()
    .from(boards)
    .where(
      and(
        eq(boards.collectionId, id),
        eq(boards.ownerId, folder.owner),
        eq(boards.kind, 'board'),
        isNull(boards.archivedAt),
        isNotNull(boards.savedAt),
      ),
    )
    .orderBy(asc(boards.id));
}

export const copyRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, redis, storage, config } = app.deps;
  const bucket = config.S3_BUCKET_FILES;
  for (const kind of ['boards', 'collections'] as const) {
    app.post(
      `/${kind}/:id/copy`,
      {
        onRequest: app.authenticate,
        config: { rateLimit: { max: 12, timeWindow: '1 minute' } },
        schema: {
          params: z.object({ id: Uuid }),
          body: BoardTitleBody.extend({ fromPage: PageHandle.optional() }),
          response: { 200: z.object({ id: Uuid }) },
        },
      },
      async (req) => {
        const userId = currentUser(req).id;
        const { id } = req.params;
        const { title } = req.body;
        const { fromPage } = req.body;
        const lookup = (reader: Pick<Db, 'select'>) =>
          fromPage
            ? publicCopySources(reader, fromPage, id, kind)
            : sources(reader, kind, id, userId);
        const originals = await lookup(db);
        if (fromPage) await ensureProfile(db, currentUser(req));
        if (!originals.length && kind === 'boards')
          throw new HttpError(404, 'not_found', 'Board unavailable.');
        const destination = randomUUID();
        const folder = kind === 'collections' ? destination : null;
        const copies: (typeof boards.$inferInsert)[] = [];
        const docs: (typeof boardDocs.$inferInsert)[] = [];
        const files: (typeof boardFiles.$inferInsert)[] = [];
        const owners: (typeof boardMembers.$inferInsert)[] = [];
        const staged = new Set<string>();
        try {
          // Stage the objects outside the database transaction, under new private keys.
          for (let start = 0; start < originals.length; start += 16) {
            const batch = originals.slice(start, start + 16);
            const ids = batch.map((b) => b.id);
            const [saved, images, live] = await Promise.all([
              db.select().from(boardDocs).where(inArray(boardDocs.boardId, ids)),
              db.select().from(boardFiles).where(inArray(boardFiles.boardId, ids)),
              liveStates(redis, ids),
            ]);
            for (const original of batch) {
              const boardId = folder ? randomUUID() : destination;
              const doc = new Y.Doc();
              const copy = new Y.Doc();
              try {
                const persisted = saved.find((d) => d.boardId === original.id);
                if (persisted) Y.applyUpdate(doc, persisted.state);
                for (const update of live.get(original.id) ?? []) Y.applyUpdate(doc, update);
                let drawing: ReturnType<typeof copyDrawing>;
                try {
                  drawing = copy.transact(() => copyDrawing(doc, copy));
                } catch {
                  throw new HttpError(
                    409,
                    'image_pending',
                    'An image is still saving. Try again when it finishes.',
                  );
                }
                const prefix = `boards/${boardId}/`;
                const previewKey = drawing.count && original.previewKey ? `${prefix}preview` : null;
                for (const fileId of drawing.ids) {
                  const file = images.find((f) => f.boardId === original.id && f.fileId === fileId);
                  if (!file)
                    throw new HttpError(
                      409,
                      'image_missing',
                      'An image is missing. Check the original and try again.',
                    );
                  const key = `${prefix}files/${fileId}`;
                  staged.add(prefix);
                  await storage.copy(bucket, file.key, key);
                  files.push({ boardId, fileId, key, bytes: file.bytes, mime: file.mime });
                }
                if (previewKey && original.previewKey) {
                  staged.add(prefix);
                  await storage.copy(bucket, original.previewKey, previewKey);
                }
                copies.push({
                  id: boardId,
                  ownerId: userId,
                  title: folder ? original.title : title,
                  collectionId: folder,
                  savedAt: new Date(),
                  previewKey,
                  previewAt: previewKey ? new Date() : null,
                });
                owners.push({ boardId, userId, role: 'owner' });
                docs.push({ boardId, state: Y.encodeStateAsUpdate(copy) });
              } finally {
                doc.destroy();
                copy.destroy();
              }
            }
          }
          await db.transaction(async (tx) => {
            // Recheck grants and membership after storage I/O. Publish the whole copy at once.
            const current = await lookup(tx);
            if (
              current.length !== originals.length ||
              current.some((b, i) => b.id !== originals[i]?.id)
            )
              throw new HttpError(409, 'changed', 'The collection changed. Please try again.');
            if (folder) await tx.insert(collections).values({ id: folder, title, ownerId: userId });
            for (let i = 0; i < copies.length; i += 50) {
              await tx.insert(boards).values(copies.slice(i, i + 50));
              await tx.insert(boardMembers).values(owners.slice(i, i + 50));
              await tx.insert(boardDocs).values(docs.slice(i, i + 50));
            }
            for (let i = 0; i < files.length; i += 100)
              await tx.insert(boardFiles).values(files.slice(i, i + 100));
          });
          return { id: destination };
        } catch (err) {
          for (const prefix of staged)
            await storage
              .deletePrefix(bucket, prefix)
              .catch((error) => req.log.error({ err: error }, 'copy cleanup failed'));
          throw err;
        }
      },
    );
  }
};
