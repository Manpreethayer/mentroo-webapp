import { and, boardDocuments, count, eq, lt } from '@mentroo/db';
import { BoardDocument, CreateDocumentBody, DocumentUpload, LIMITS, Uuid } from '@mentroo/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { currentUser, requireBoard } from '../access';
import { HttpError } from '../app';

const BoardParams = z.object({ id: Uuid });
const Params = z.object({ id: Uuid, documentId: Uuid });

/** An upload that never finished is forgotten after this. */
const UPLOAD_WINDOW_MS = 60 * 60 * 1000;

const view = (d: typeof boardDocuments.$inferSelect): BoardDocument => ({
  id: d.id,
  name: d.name,
  bytes: d.bytes,
  pages: d.pages,
  createdBy: d.createdBy,
  createdAt: d.createdAt.toISOString(),
});

/**
 * PDFs on a board. The bytes go straight from the browser to storage (a book can be 100 MB;
 * the API never holds it): create, upload to the signed URL, then `ready`, which checks that
 * a PDF of the promised size arrived. Readers get a signed URL to read it from.
 */
export const documentRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, storage, config } = app.deps;
  const bucket = config.S3_BUCKET_DOCUMENTS;

  app.post(
    '/boards/:id/documents',
    {
      onRequest: app.authenticateGuest,
      config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
      schema: {
        params: BoardParams,
        body: CreateDocumentBody,
        response: { 200: DocumentUpload },
      },
    },
    async (req) => {
      const user = currentUser(req);
      const { board, role } = await requireBoard(db, req.params.id, user.id);
      if (role !== 'owner' && !board.everyoneCanDraw)
        throw new HttpError(403, 'view_only', 'The board is view-only right now.');

      // Uploads that were started and dropped don't count (or linger).
      await db
        .delete(boardDocuments)
        .where(
          and(
            eq(boardDocuments.boardId, board.id),
            eq(boardDocuments.ready, false),
            lt(boardDocuments.createdAt, new Date(Date.now() - UPLOAD_WINDOW_MS)),
          ),
        );
      const [{ n } = { n: 0 }] = await db
        .select({ n: count() })
        .from(boardDocuments)
        .where(eq(boardDocuments.boardId, board.id));
      if (n >= LIMITS.documentsPerBoard)
        throw new HttpError(
          409,
          'too_many',
          `A board holds up to ${LIMITS.documentsPerBoard} PDFs. Remove one to add another.`,
        );

      const id = crypto.randomUUID();
      const key = `boards/${board.id}/documents/${id}.pdf`;
      const [row] = await db
        .insert(boardDocuments)
        .values({
          id,
          boardId: board.id,
          name: req.body.name,
          key,
          bytes: req.body.bytes,
          pages: req.body.pages,
          createdBy: user.id,
        })
        .returning();
      if (!row) throw new Error('insert failed');
      const uploadUrl = await storage.uploadUrl(
        bucket,
        key,
        'application/pdf',
        req.body.bytes,
        UPLOAD_WINDOW_MS / 1000,
      );
      return { document: view(row), uploadUrl };
    },
  );

  app.post(
    '/boards/:id/documents/:documentId/ready',
    {
      onRequest: app.authenticateGuest,
      schema: { params: Params, response: { 200: BoardDocument } },
    },
    async (req) => {
      const user = currentUser(req);
      await requireBoard(db, req.params.id, user.id);
      const [doc] = await db
        .select()
        .from(boardDocuments)
        .where(
          and(
            eq(boardDocuments.id, req.params.documentId),
            eq(boardDocuments.boardId, req.params.id),
          ),
        );
      if (!doc || doc.createdBy !== user.id)
        throw new HttpError(404, 'not_found', 'That upload was not found.');
      if (doc.ready) return view(doc);
      const stored = await storage.peek(bucket, doc.key, 5);
      if (!stored) throw new HttpError(409, 'not_uploaded', 'The file has not arrived yet.');
      // Storage enforced the size and type on upload; the bytes must also be a PDF.
      if (stored.bytes !== doc.bytes || stored.head.toString('latin1') !== '%PDF-') {
        await storage.delete(bucket, doc.key);
        await db.delete(boardDocuments).where(eq(boardDocuments.id, doc.id));
        throw new HttpError(415, 'unsupported', 'That file isn’t a PDF.');
      }
      const [row] = await db
        .update(boardDocuments)
        .set({ ready: true })
        .where(eq(boardDocuments.id, doc.id))
        .returning();
      return view(row ?? doc);
    },
  );

  app.get(
    '/boards/:id/documents/:documentId',
    {
      onRequest: app.authenticateGuest,
      schema: { params: Params, response: { 200: z.object({ url: z.string() }) } },
    },
    async (req) => {
      const user = currentUser(req);
      await requireBoard(db, req.params.id, user.id);
      const [doc] = await db
        .select()
        .from(boardDocuments)
        .where(
          and(
            eq(boardDocuments.id, req.params.documentId),
            eq(boardDocuments.boardId, req.params.id),
            eq(boardDocuments.ready, true),
          ),
        );
      if (!doc) throw new HttpError(404, 'not_found', 'That PDF was removed from the board.');
      // Long enough for a long read: the reader fetches pages as they're needed.
      return { url: await storage.signedUrl(bucket, doc.key, 12 * 3600) };
    },
  );

  app.delete(
    '/boards/:id/documents/:documentId',
    {
      onRequest: app.authenticateGuest,
      schema: { params: Params },
    },
    async (req) => {
      const user = currentUser(req);
      const { role } = await requireBoard(db, req.params.id, user.id);
      const [doc] = await db
        .select()
        .from(boardDocuments)
        .where(
          and(
            eq(boardDocuments.id, req.params.documentId),
            eq(boardDocuments.boardId, req.params.id),
          ),
        );
      if (!doc) return { ok: true };
      // The host, or whoever added it.
      if (role !== 'owner' && doc.createdBy !== user.id)
        throw new HttpError(403, 'forbidden', 'Only the host or the person who added it can.');
      await storage.delete(bucket, doc.key);
      await db.delete(boardDocuments).where(eq(boardDocuments.id, doc.id));
      return { ok: true };
    },
  );
};
