import { and, boardMembers, boards, desc, eq, isNotNull, isNull, sql } from '@mentroo/db';
import {
  Board,
  BoardListQuery,
  BoardSettingsBody,
  BoardSummary,
  BoardTitleBody,
  JoinBoardBody,
  LIMITS,
  PEOPLE_CHANNEL,
  type PeopleSignal,
  pageOf,
  QuickBoardBody,
  Uuid,
} from '@mentroo/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { boardAccess, boardView, currentUser, ensureProfile, requireBoard } from '../access';
import { HttpError } from '../app';
import { closeBoards, eraseBoard } from '../cleanup';
import { decodeCursor, encodeCursor, toPage } from '../pages';

const Params = z.object({ id: Uuid });

export const boardRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, invites, config, storage } = app.deps;
  const previewUrl = (key: string) => storage.signedUrl(config.S3_BUCKET_FILES, key, 6 * 3600);
  const view = (board: typeof boards.$inferSelect, role: 'owner' | 'participant') =>
    boardView(db, { invites, webUrl: config.WEB_URL }, board, role);

  /**
   * A page of boards, most recent first: `owned` (your dashboard: saved, not deleted), `shared`
   * (boards other people invited you to) or `deleted` (yours, newest deletion first). `q`
   * searches names.
   */
  app.get(
    '/boards',
    {
      onRequest: app.authenticate,
      schema: { querystring: BoardListQuery, response: { 200: pageOf(BoardSummary) } },
    },
    async (req) => {
      const user = currentUser(req);
      await ensureProfile(db, user);
      const scope = req.query.scope ?? 'owned';
      const limit = req.query.limit ?? 24;
      const after = decodeCursor(req.query.cursor);
      const sortKey =
        scope === 'deleted'
          ? sql`${boards.archivedAt}`
          : scope === 'shared'
            ? sql`coalesce(${boards.lastSessionAt}, ${boardMembers.joinedAt})`
            : sql`coalesce(${boards.lastSessionAt}, ${boards.savedAt})`;
      const scoped = and(
        // Reading rooms live with books, not on the boards pages.
        eq(boards.kind, 'board'),
        scope === 'shared'
          ? and(
              eq(boardMembers.userId, user.id),
              eq(boardMembers.role, 'participant'),
              isNull(boards.archivedAt),
            )
          : scope === 'deleted'
            ? and(eq(boards.ownerId, user.id), isNotNull(boards.archivedAt))
            : and(
                eq(boards.ownerId, user.id),
                isNotNull(boards.savedAt),
                isNull(boards.archivedAt),
              ),
      );
      // A literal match: % and _ in what was typed aren't wildcards.
      const q = req.query.q?.replace(/[\\%_]/g, (c) => `\\${c}`);
      const base = db
        .select({
          id: boards.id,
          title: boards.title,
          savedAt: boards.savedAt,
          createdAt: boards.createdAt,
          lastSessionAt: boards.lastSessionAt,
          archivedAt: boards.archivedAt,
          previewKey: boards.previewKey,
          sort: sql<string>`${sortKey}::text`,
          // Written out by hand: inside a select list Drizzle drops the table from column
          // names, so `sessions.board_id = boards.id` would compare the subquery with itself.
          sessionCount: sql<number>`(select count(*)::int from "sessions" s where s.board_id = "boards"."id" and s.ended_at is not null)`,
          memberCount: sql<number>`(select count(*)::int from "board_members" m where m.board_id = "boards"."id")`,
          ownerName: sql<
            string | null
          >`(select p.display_name from "profiles" p where p.id = "boards"."owner_id")`,
        })
        .from(boards);
      const rows = await (scope === 'shared'
        ? base.innerJoin(boardMembers, eq(boardMembers.boardId, boards.id))
        : base
      )
        .where(
          and(
            scoped,
            q ? sql`${boards.title} ilike ${`%${q}%`}` : undefined,
            after
              ? sql`(${sortKey}, ${boards.id}) < (${after[0]}::timestamptz, ${after[1]}::uuid)`
              : undefined,
          ),
        )
        .orderBy(desc(sortKey), desc(boards.id))
        .limit(limit + 1);
      const page = toPage(rows, limit, (r) => encodeCursor(r.sort, r.id));
      return {
        nextCursor: page.nextCursor,
        items: await Promise.all(
          page.items.map(async (r) => ({
            id: r.id,
            title: r.title,
            savedAt: (r.savedAt ?? r.createdAt).toISOString(),
            lastSessionAt: r.lastSessionAt?.toISOString() ?? null,
            sessionCount: r.sessionCount,
            memberCount: r.memberCount,
            ownerName: scope === 'shared' ? r.ownerName : null,
            deletedAt: r.archivedAt?.toISOString() ?? null,
            previewUrl: r.previewKey ? await previewUrl(r.previewKey) : null,
          })),
        ),
      };
    },
  );

  /** A new saved board (accounts only; guests start quick boards). */
  app.post(
    '/boards',
    {
      onRequest: app.authenticate,
      schema: { body: BoardTitleBody, response: { 200: BoardSummary } },
    },
    async (req) => {
      const user = currentUser(req);
      await ensureProfile(db, user);
      const board = await db.transaction(async (tx) => {
        const [b] = await tx
          .insert(boards)
          .values({ ownerId: user.id, title: req.body.title, savedAt: new Date() })
          .returning();
        if (!b) throw new HttpError(500, 'internal', 'Could not create the board.');
        await tx.insert(boardMembers).values({ boardId: b.id, userId: user.id, role: 'owner' });
        return b;
      });
      return {
        id: board.id,
        title: board.title,
        savedAt: (board.savedAt ?? board.createdAt).toISOString(),
        lastSessionAt: null,
        sessionCount: 0,
        memberCount: 1,
        ownerName: null,
        deletedAt: null,
        previewUrl: null,
      };
    },
  );

  /**
   * A small picture of the drawing for the board's card. The browser draws it (the server has
   * no renderer) and sends it after changes settle; anyone who can draw on the board may.
   */
  app.put(
    '/boards/:id/preview',
    {
      onRequest: app.authenticateGuest,
      bodyLimit: LIMITS.previewBytes,
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
      schema: { params: Params },
    },
    async (req) => {
      const user = currentUser(req);
      const { board, role } = await requireBoard(db, req.params.id, user.id);
      if (role !== 'owner' && !board.everyoneCanDraw)
        throw new HttpError(403, 'view_only', 'The board is view-only right now.');
      const mime = (req.headers['content-type'] ?? '').split(';')[0] ?? '';
      const body = req.body as Buffer;
      const ok =
        Buffer.isBuffer(body) &&
        ((mime === 'image/png' && body[0] === 0x89 && body[1] === 0x50) ||
          (mime === 'image/webp' && body.subarray(8, 12).toString('latin1') === 'WEBP') ||
          (mime === 'image/jpeg' && body[0] === 0xff && body[1] === 0xd8));
      if (!ok) throw new HttpError(415, 'unsupported', 'A preview is a PNG, WebP or JPEG image.');
      // Under the board's folder, so it's erased with the board.
      const key = `boards/${board.id}/preview`;
      await storage.put(config.S3_BUCKET_FILES, key, body, mime);
      await db
        .update(boards)
        .set({ previewKey: key, previewAt: new Date() })
        .where(eq(boards.id, board.id));
      return { ok: true };
    },
  );

  app.patch(
    '/boards/:id',
    { onRequest: app.authenticate, schema: { params: Params, body: BoardTitleBody } },
    async (req) => {
      const user = currentUser(req);
      const [row] = await db
        .update(boards)
        .set({ title: req.body.title, updatedAt: new Date() })
        .where(and(eq(boards.id, req.params.id), eq(boards.ownerId, user.id)))
        .returning({ id: boards.id });
      if (!row) throw new HttpError(404, 'not_found', 'Board not found.');
      return { ok: true };
    },
  );

  /** Undo an archive: the board comes back to the dashboard. */
  app.post(
    '/boards/:id/restore',
    { onRequest: app.authenticate, schema: { params: Params } },
    async (req) => {
      const user = currentUser(req);
      const [row] = await db
        .update(boards)
        .set({ archivedAt: null })
        .where(and(eq(boards.id, req.params.id), eq(boards.ownerId, user.id)))
        .returning({ id: boards.id });
      if (!row) throw new HttpError(404, 'not_found', 'Board not found.');
      return { ok: true };
    },
  );

  /**
   * Delete (shown as "Delete board"; stored as an archive so the owner can undo). The board leaves
   * the dashboard and stops working for everyone: its link, the board, its replays. Anyone on it
   * now is shown out, and a session in progress ends.
   */
  app.delete(
    '/boards/:id',
    { onRequest: app.authenticate, schema: { params: Params } },
    async (req) => {
      const user = currentUser(req);
      const [row] = await db
        .update(boards)
        .set({ archivedAt: new Date() })
        .where(and(eq(boards.id, req.params.id), eq(boards.ownerId, user.id)))
        .returning({ id: boards.id });
      if (!row) throw new HttpError(404, 'not_found', 'Board not found.');
      await closeBoards(app.deps, [row.id]);
      return { ok: true };
    },
  );

  /** Erase a deleted board now, instead of waiting for it to be erased on its own. */
  app.delete(
    '/boards/:id/forever',
    { onRequest: app.authenticate, schema: { params: Params } },
    async (req) => {
      const user = currentUser(req);
      const [row] = await db
        .select({ id: boards.id })
        .from(boards)
        .where(
          and(
            eq(boards.id, req.params.id),
            eq(boards.ownerId, user.id),
            isNotNull(boards.archivedAt),
          ),
        );
      if (!row) throw new HttpError(404, 'not_found', 'Board not found.');
      await eraseBoard(app.deps, row.id);
      return { ok: true };
    },
  );

  /**
   * A board that isn't on anyone's dashboard yet: what "Start a session" on the landing page makes. Guests may
   * create them (rate limited); a guest's board expires unless they sign in.
   */
  app.post(
    '/boards/quick',
    {
      onRequest: app.authenticateGuest,
      config: { rateLimit: { max: 10, timeWindow: '1 hour' } },
      schema: { body: QuickBoardBody, response: { 200: Board } },
    },
    async (req) => {
      const user = currentUser(req);
      await ensureProfile(db, user);
      const board = await db.transaction(async (tx) => {
        const [b] = await tx
          .insert(boards)
          .values({
            ownerId: user.id,
            title: req.body.title ?? 'Quick board',
            expiresAt: user.isAnonymous ? new Date(Date.now() + LIMITS.guestBoardTtlMs) : null,
          })
          .returning();
        if (!b) throw new HttpError(500, 'internal', 'Could not create the board.');
        await tx.insert(boardMembers).values({ boardId: b.id, userId: user.id, role: 'owner' });
        return b;
      });
      return view(board, 'owner');
    },
  );

  app.get(
    '/boards/:id',
    { onRequest: app.authenticateGuest, schema: { params: Params, response: { 200: Board } } },
    async (req) => {
      const user = currentUser(req);
      const { board, role } = await requireBoard(db, req.params.id, user.id);
      // For the sidebar's Recent.
      await db
        .update(boardMembers)
        .set({ openedAt: new Date() })
        .where(and(eq(boardMembers.boardId, board.id), eq(boardMembers.userId, user.id)));
      return view(board, role);
    },
  );

  /** Someone opening the invite link. Idempotent; the owner joining their own board is a no-op. */
  app.post(
    '/boards/:id/join',
    {
      onRequest: app.authenticateGuest,
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
      schema: { params: Params, body: JoinBoardBody, response: { 200: Board } },
    },
    async (req) => {
      const user = currentUser(req);
      await ensureProfile(db, user);
      const existing = await boardAccess(db, req.params.id, user.id);
      if (existing) return view(existing.board, existing.role);
      const [board] = await db
        .select()
        .from(boards)
        .where(and(eq(boards.id, req.params.id), isNull(boards.archivedAt)));
      if (!board || !invites.verify(board.id, board.inviteVersion, req.body.token))
        throw new HttpError(
          404,
          'invalid_invite',
          'This link has expired. Ask the host for a new one.',
        );
      await db
        .insert(boardMembers)
        .values({ boardId: board.id, userId: user.id, role: 'participant' })
        .onConflictDoNothing();
      return view(board, 'participant');
    },
  );

  /** New link: everyone who joined stays, but old links stop working. */
  app.post(
    '/boards/:id/invite/reset',
    { onRequest: app.authenticateGuest, schema: { params: Params, response: { 200: Board } } },
    async (req) => {
      const user = currentUser(req);
      const { board } = await requireBoard(db, req.params.id, user.id, 'owner');
      const [updated] = await db
        .update(boards)
        .set({ inviteVersion: board.inviteVersion + 1, updatedAt: new Date() })
        .where(eq(boards.id, board.id))
        .returning();
      return view(updated ?? board, 'owner');
    },
  );

  /** Put a quick board on the owner's dashboard under a name (e.g. after a guest signs in). */
  app.post(
    '/boards/:id/save',
    {
      onRequest: app.authenticate,
      schema: { params: Params, body: BoardTitleBody, response: { 200: Board } },
    },
    async (req) => {
      const user = currentUser(req);
      const { board } = await requireBoard(db, req.params.id, user.id, 'owner');
      const now = new Date();
      const [updated] = await db
        .update(boards)
        .set({ title: req.body.title, savedAt: now, expiresAt: null, updatedAt: now })
        .where(and(eq(boards.id, board.id), isNull(boards.savedAt)))
        .returning();
      if (!updated)
        throw new HttpError(409, 'already_saved', 'This board is already in your boards.');
      return view(updated, 'owner');
    },
  );

  const signal = (sig: PeopleSignal) => app.deps.redis.publish(PEOPLE_CHANNEL, JSON.stringify(sig));

  /** Owner settings. Turning drawing off makes everyone else view-only at once. */
  app.patch(
    '/boards/:id/settings',
    {
      onRequest: app.authenticateGuest,
      schema: { params: Params, body: BoardSettingsBody, response: { 200: Board } },
    },
    async (req) => {
      const user = currentUser(req);
      const { board } = await requireBoard(db, req.params.id, user.id, 'owner');
      const [updated] = await db
        .update(boards)
        .set({ everyoneCanDraw: req.body.everyoneCanDraw, updatedAt: new Date() })
        .where(eq(boards.id, board.id))
        .returning();
      await signal({
        boardId: board.id,
        action: 'settings',
        everyoneCanDraw: req.body.everyoneCanDraw,
      });
      return view(updated ?? board, 'owner');
    },
  );

  /**
   * Ask one person (or everyone but the owner) to mute. Like Meet and Zoom, they can unmute
   * themselves; removing someone is the hard stop.
   */
  app.post(
    '/boards/:id/people/:userId/mute',
    {
      onRequest: app.authenticateGuest,
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
      schema: { params: Params.extend({ userId: z.union([Uuid, z.literal('everyone')]) }) },
    },
    async (req) => {
      const user = currentUser(req);
      await requireBoard(db, req.params.id, user.id, 'owner');
      await signal({ boardId: req.params.id, action: 'mute', userId: req.params.userId });
      return { ok: true };
    },
  );

  /** Remove someone from the board (owner), or leave it (anyone but the owner). */
  app.delete(
    '/boards/:id/members/:userId',
    { onRequest: app.authenticateGuest, schema: { params: Params.extend({ userId: Uuid }) } },
    async (req) => {
      const user = currentUser(req);
      const access = await requireBoard(db, req.params.id, user.id);
      const self = req.params.userId === user.id;
      if (self ? access.role === 'owner' : access.role !== 'owner')
        throw new HttpError(403, 'forbidden', 'You cannot remove this person.');
      await db
        .delete(boardMembers)
        .where(
          and(eq(boardMembers.boardId, req.params.id), eq(boardMembers.userId, req.params.userId)),
        );
      // Closes their board connection, which also drops them from everyone's call.
      await signal({ boardId: req.params.id, action: 'remove', userId: req.params.userId });
      return { ok: true };
    },
  );
};
