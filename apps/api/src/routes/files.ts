import { and, boardFiles, eq } from '@mentroo/db';
import { LIMITS, Uuid } from '@mentroo/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { currentUser, requireBoard } from '../access';
import { HttpError } from '../app';

const Params = z.object({ id: Uuid, fileId: z.string().regex(/^[A-Za-z0-9_-]{8,100}$/) });
const IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/svg+xml',
]);

/**
 * Images on a board. Excalidraw elements reference a `fileId`; the board's Yjs doc only says
 * which files exist, and each client fetches the bytes through a signed URL.
 */
export const fileRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, storage, config } = app.deps;

  app.put(
    '/boards/:id/files/:fileId',
    {
      onRequest: app.authenticateGuest,
      bodyLimit: LIMITS.imageBytes,
      config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
      schema: { params: Params },
    },
    async (req) => {
      const user = currentUser(req);
      await requireBoard(db, req.params.id, user.id);
      const mime = (req.headers['content-type'] ?? '').split(';')[0] ?? '';
      if (!IMAGE_TYPES.has(mime))
        throw new HttpError(415, 'unsupported', 'Only images can be added.');
      const body = req.body as Buffer;
      if (!Buffer.isBuffer(body) || body.length === 0)
        throw new HttpError(400, 'bad_request', 'Empty file.');
      const key = `boards/${req.params.id}/files/${req.params.fileId}`;
      // A file id is the content's hash in Excalidraw, so a second upload is the same bytes.
      const [existing] = await db
        .select()
        .from(boardFiles)
        .where(
          and(eq(boardFiles.boardId, req.params.id), eq(boardFiles.fileId, req.params.fileId)),
        );
      if (existing) return { ok: true };
      await storage.put(config.S3_BUCKET_FILES, key, body, mime);
      await db
        .insert(boardFiles)
        .values({
          boardId: req.params.id,
          fileId: req.params.fileId,
          key,
          mime,
          bytes: body.length,
        })
        .onConflictDoNothing();
      return { ok: true };
    },
  );

  app.get(
    '/boards/:id/files/:fileId',
    {
      onRequest: app.authenticateGuest,
      schema: {
        params: Params,
        response: { 200: z.object({ url: z.string(), mime: z.string() }) },
      },
    },
    async (req) => {
      const user = currentUser(req);
      await requireBoard(db, req.params.id, user.id);
      const [file] = await db
        .select()
        .from(boardFiles)
        .where(
          and(eq(boardFiles.boardId, req.params.id), eq(boardFiles.fileId, req.params.fileId)),
        );
      if (!file) throw new HttpError(404, 'not_found', 'File not found.');
      return {
        url: await storage.signedUrl(config.S3_BUCKET_FILES, file.key, 3600),
        mime: file.mime,
      };
    },
  );
};
