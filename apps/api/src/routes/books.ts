import {
  and,
  boardBooks,
  boardMembers,
  boards,
  bookNotebooks,
  bookReadableBy,
  books,
  count,
  type Db,
  desc,
  eq,
  inArray,
  isNull,
  lt,
  profiles,
  sql,
} from '@mentroo/db';
import {
  Book,
  BookUpload,
  CreateBookBody,
  LIMITS,
  RenameBookBody,
  SharedBook,
  Uuid,
} from '@mentroo/shared';
import { FEATURES } from '@mentroo/shared/constants';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { currentUser, ensureProfile } from '../access';
import { HttpError } from '../app';
import { eraseBoard } from '../cleanup';
import type { Config } from '../config';
import { summarize } from '../notebook-summary';
import type { Storage } from '../storage';

const BookParams = z.object({ id: Uuid });

/** An upload that never finished is forgotten after this. */
const UPLOAD_WINDOW_MS = 60 * 60 * 1000;
const COVER_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

type Row = typeof books.$inferSelect;

/**
 * Books (PDFs) in people's libraries. The bytes go straight from the browser to storage (a
 * textbook can be 100 MB; the API never holds it): create, upload to the signed URL, then
 * `ready`, which checks that a PDF of the promised size arrived. A book is read alone from the
 * library, or together after it's brought onto a board.
 */
export const bookRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, storage, config } = app.deps;
  const bucket = config.S3_BUCKET_DOCUMENTS;

  /** The books as the client sees them, with this person's progress in each. */
  async function views(rows: Row[], userId: string): Promise<Book[]> {
    if (!rows.length) return [];
    const notes =
      !FEATURES.studyProgress && !FEATURES.flashcards
        ? []
        : await db
            .select({ bookId: bookNotebooks.bookId, state: bookNotebooks.state })
            .from(bookNotebooks)
            .where(
              and(
                eq(bookNotebooks.userId, userId),
                inArray(
                  bookNotebooks.bookId,
                  rows.map((r) => r.id),
                ),
              ),
            );
    const states = new Map(notes.map((n) => [n.bookId, n.state]));
    const now = Date.now();
    return Promise.all(
      rows.map(async (r) => {
        const state = states.get(r.id);
        return {
          id: r.id,
          name: r.name,
          bytes: r.bytes,
          pages: r.pages,
          ownerId: r.ownerId,
          createdAt: r.createdAt.toISOString(),
          coverUrl: r.coverKey
            ? await storage.signedUrl(config.S3_BUCKET_FILES, r.coverKey, 6 * 3600)
            : null,
          mine: r.ownerId === userId,
          progress: state ? summarize(state, r.id, now) : null,
        };
      }),
    );
  }

  async function readable(bookId: string, userId: string) {
    const [row] = await db
      .select()
      .from(books)
      .where(
        and(
          eq(books.id, bookId),
          eq(books.ready, true),
          FEATURES.readingRooms ? bookReadableBy(userId) : eq(books.ownerId, userId),
        ),
      );
    if (!row) throw new HttpError(404, 'not_found', 'That PDF isn’t here any more.');
    return row;
  }

  async function owned(bookId: string, userId: string) {
    const [row] = await db
      .select()
      .from(books)
      .where(and(eq(books.id, bookId), eq(books.ownerId, userId)));
    if (!row) throw new HttpError(404, 'not_found', 'That PDF isn’t in your library.');
    return row;
  }

  /* ---------------------------------------------------------------- your library */

  app.get(
    '/books',
    { onRequest: app.authenticateGuest, schema: { response: { 200: z.array(Book) } } },
    async (req) => {
      const user = currentUser(req);
      const rows = await db
        .select()
        .from(books)
        .where(and(eq(books.ownerId, user.id), eq(books.ready, true)))
        .orderBy(desc(books.createdAt));
      return views(rows, user.id);
    },
  );

  app.post(
    '/books',
    {
      onRequest: app.authenticateGuest,
      config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
      schema: { body: CreateBookBody, response: { 200: BookUpload } },
    },
    async (req) => {
      const user = currentUser(req);
      // A library is kept, so it needs an account (a guest's things are deleted after a week).
      if (user.isAnonymous)
        throw new HttpError(403, 'sign_in_required', 'Sign in to keep PDFs in your library.');
      await ensureProfile(db, user);
      // Uploads that were started and dropped don't count (or linger).
      await db
        .delete(books)
        .where(
          and(
            eq(books.ownerId, user.id),
            eq(books.ready, false),
            lt(books.createdAt, new Date(Date.now() - UPLOAD_WINDOW_MS)),
          ),
        );
      const [{ n, used } = { n: 0, used: 0 }] = await db
        .select({ n: count(), used: sql<number>`coalesce(sum(${books.bytes}), 0)::bigint` })
        .from(books)
        .where(eq(books.ownerId, user.id));
      if (Number(used) + req.body.bytes > LIMITS.libraryBytes)
        throw new HttpError(
          409,
          'library_full',
          `Your library is full (${LIMITS.libraryBytes / 1024 ** 3} GB). Delete a PDF to make room.`,
        );
      if (n >= LIMITS.booksPerUser)
        throw new HttpError(
          409,
          'too_many',
          `Your library holds up to ${LIMITS.booksPerUser} PDFs. Delete one to add another.`,
        );
      const id = crypto.randomUUID();
      const key = `users/${user.id}/books/${id}.pdf`;
      const [row] = await db
        .insert(books)
        .values({
          id,
          ownerId: user.id,
          name: req.body.name,
          key,
          bytes: req.body.bytes,
          pages: req.body.pages,
        })
        .returning();
      if (!row) throw new Error('insert failed');
      const upload = await storage.uploadUrl(
        bucket,
        key,
        'application/pdf',
        req.body.bytes,
        UPLOAD_WINDOW_MS / 1000,
      );
      const [book] = await views([row], user.id);
      return { book: book as Book, uploadUrl: upload.url, uploadHeaders: upload.headers };
    },
  );

  app.post(
    '/books/:id/ready',
    { onRequest: app.authenticateGuest, schema: { params: BookParams, response: { 200: Book } } },
    async (req) => {
      const user = currentUser(req);
      const book = await owned(req.params.id, user.id);
      if (!book.ready) {
        const stored = await storage.peek(bucket, book.key, 5);
        if (!stored) throw new HttpError(409, 'not_uploaded', 'The file has not arrived yet.');
        // Storage enforced the size and type on upload; the bytes must also be a PDF.
        if (stored.bytes !== book.bytes || stored.head.toString('latin1') !== '%PDF-') {
          await storage.delete(bucket, book.key);
          await db.delete(books).where(eq(books.id, book.id));
          throw new HttpError(415, 'unsupported', 'That file isn’t a PDF.');
        }
        await db.update(books).set({ ready: true }).where(eq(books.id, book.id));
      }
      const [view] = await views([{ ...book, ready: true }], user.id);
      return view as Book;
    },
  );

  // The cover: the browser draws page one small and sends it (the server has no PDF renderer).
  app.put(
    '/books/:id/cover',
    {
      onRequest: app.authenticateGuest,
      bodyLimit: LIMITS.coverBytes,
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
      schema: { params: BookParams },
    },
    async (req) => {
      const user = currentUser(req);
      const book = await owned(req.params.id, user.id);
      const mime = (req.headers['content-type'] ?? '').split(';')[0] ?? '';
      const body = req.body as Buffer;
      const looksRight =
        Buffer.isBuffer(body) &&
        ((mime === 'image/jpeg' && body[0] === 0xff && body[1] === 0xd8) ||
          (mime === 'image/png' && body[0] === 0x89 && body[1] === 0x50) ||
          (mime === 'image/webp' && body.subarray(8, 12).toString('latin1') === 'WEBP'));
      if (!COVER_TYPES.has(mime) || !looksRight)
        throw new HttpError(415, 'unsupported', 'A cover is a JPEG, PNG or WebP image.');
      const key = `books/${book.id}/cover`;
      await storage.put(config.S3_BUCKET_FILES, key, body, mime);
      await db.update(books).set({ coverKey: key }).where(eq(books.id, book.id));
      return { ok: true };
    },
  );

  app.get(
    '/books/:id',
    {
      onRequest: app.authenticateGuest,
      schema: {
        params: BookParams,
        response: { 200: z.object({ book: Book, url: z.string() }) },
      },
    },
    async (req) => {
      const user = currentUser(req);
      const row = await readable(req.params.id, user.id);
      // For the sidebar's Recent.
      if (row.ownerId === user.id)
        await db.update(books).set({ openedAt: new Date() }).where(eq(books.id, row.id));
      const [book] = await views([row], user.id);
      // The same URL for 6 hours (valid for at least 6 more), so reopening a big book reuses the
      // browser's copy; the reader fetches pages as they're needed.
      return {
        book: book as Book,
        url: await storage.signedUrl(bucket, row.key, 12 * 3600, { stableFor: 6 * 3600 }),
      };
    },
  );

  app.patch(
    '/books/:id',
    {
      onRequest: app.authenticateGuest,
      schema: { params: BookParams, body: RenameBookBody },
    },
    async (req) => {
      const user = currentUser(req);
      await owned(req.params.id, user.id);
      await db.update(books).set({ name: req.body.name }).where(eq(books.id, req.params.id));
      return { ok: true };
    },
  );

  app.delete(
    '/books/:id',
    { onRequest: app.authenticateGuest, schema: { params: BookParams } },
    async (req) => {
      const user = currentUser(req);
      const book = await owned(req.params.id, user.id);
      await deleteBooks({ db, storage, config }, [book]);
      return { ok: true };
    },
  );

  /* ---------------------------------------------------------------- reading together */
  if (!FEATURES.readingRooms) return;

  /**
   * Read a book with others: its reading room (made the first time). A room has what a board
   * has (people, invite link, the call, follow, recording) with the book instead of a canvas.
   * One per book; the book's owner hosts it.
   */
  app.post(
    '/books/:id/room',
    {
      onRequest: app.authenticateGuest,
      schema: { params: BookParams, response: { 200: z.object({ roomId: Uuid }) } },
    },
    async (req) => {
      const user = currentUser(req);
      const book = await owned(req.params.id, user.id);
      if (!book.ready)
        throw new HttpError(409, 'not_uploaded', 'That PDF hasn’t finished uploading.');
      const [existing] = await db
        .select({ id: boards.id })
        .from(boardBooks)
        .innerJoin(boards, eq(boards.id, boardBooks.boardId))
        .where(
          and(
            eq(boardBooks.bookId, book.id),
            eq(boards.kind, 'reading'),
            eq(boards.ownerId, user.id),
            isNull(boards.archivedAt),
          ),
        );
      if (existing) return { roomId: existing.id };
      const roomId = await db.transaction(async (tx) => {
        const [room] = await tx
          .insert(boards)
          .values({ ownerId: user.id, title: book.name, kind: 'reading', savedAt: new Date() })
          .returning({ id: boards.id });
        if (!room) throw new Error('insert failed');
        await tx.insert(boardMembers).values({ boardId: room.id, userId: user.id, role: 'owner' });
        await tx.insert(boardBooks).values({ boardId: room.id, bookId: book.id, addedBy: user.id });
        return room.id;
      });
      return { roomId };
    },
  );

  /** Books other people invited you to read with them (their reading rooms you're in). */
  app.get(
    '/books/shared',
    { onRequest: app.authenticateGuest, schema: { response: { 200: z.array(SharedBook) } } },
    async (req) => {
      const user = currentUser(req);
      const rows = await db
        .select({ roomId: boards.id, book: books, ownerName: profiles.displayName })
        .from(boardMembers)
        .innerJoin(boards, eq(boards.id, boardMembers.boardId))
        .innerJoin(boardBooks, eq(boardBooks.boardId, boards.id))
        .innerJoin(books, eq(books.id, boardBooks.bookId))
        .innerJoin(profiles, eq(profiles.id, boards.ownerId))
        .where(
          and(
            eq(boardMembers.userId, user.id),
            eq(boardMembers.role, 'participant'),
            eq(boards.kind, 'reading'),
            isNull(boards.archivedAt),
          ),
        )
        .orderBy(desc(boardMembers.joinedAt));
      const views_ = await views(
        rows.map((r) => r.book),
        user.id,
      );
      return rows.map((r, i) => ({
        roomId: r.roomId,
        ownerName: r.ownerName,
        book: views_[i] as Book,
      }));
    },
  );
};

/** Delete books for good: the files, the covers, and (by cascade) notebooks and board links. */
export async function deleteBooks(
  {
    db,
    storage,
    config,
  }: {
    db: Db;
    storage: Storage;
    config: Pick<Config, 'S3_BUCKET_DOCUMENTS' | 'S3_BUCKET_FILES' | 'S3_BUCKET_RECORDINGS'>;
  },
  rows: Pick<Row, 'id' | 'key' | 'coverKey'>[],
) {
  for (const b of rows) {
    // Its reading rooms go with it (their recordings too); drawing boards are never touched.
    const rooms = await db
      .select({ id: boards.id })
      .from(boardBooks)
      .innerJoin(boards, eq(boards.id, boardBooks.boardId))
      .where(and(eq(boardBooks.bookId, b.id), eq(boards.kind, 'reading')));
    for (const r of rooms) await eraseBoard({ db, storage, config }, r.id);
    await storage.delete(config.S3_BUCKET_DOCUMENTS, b.key);
    if (b.coverKey) await storage.delete(config.S3_BUCKET_FILES, b.coverKey);
    await db.delete(books).where(eq(books.id, b.id));
  }
}
