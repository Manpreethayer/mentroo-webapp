import {
  and,
  boardMembers,
  boards,
  collections,
  desc,
  eq,
  invitations,
  isNotNull,
  isNull,
  or,
  sql,
} from '@mentroo/db';
import {
  AccessMember,
  Board,
  BoardListQuery,
  BoardSettingsBody,
  BoardSummary,
  BoardTitleBody,
  CreateBoardBody,
  FEATURES,
  JoinBoardBody,
  LIMITS,
  MemberQuery,
  PEOPLE_CHANNEL,
  type PeopleSignal,
  pageOf,
  QuickBoardBody,
  Uuid,
} from '@mentroo/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  boardAccess,
  boardView,
  currentUser,
  enabledBoard,
  ensureProfile,
  requireBoard,
} from '../access';
import { HttpError } from '../app';
import { closeBoards, eraseBoard } from '../cleanup';
import { memberPage } from '../members';
import { decodeCursor, encodeCursor, toPage } from '../pages';

import { checkTarget } from './collections';

const Params = z.object({ id: Uuid });

export const boardRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, invites, config, storage } = app.deps;
  const previewUrl = (key: string) => storage.signedUrl(config.S3_BUCKET_FILES, key, 6 * 3600);
  const view = (
    board: typeof boards.$inferSelect,
    role: 'owner' | 'participant',
    access?: { collection?: Board['collection']; canEdit?: boolean },
  ) => boardView(db, { invites, webUrl: config.WEB_URL }, board, role, access);

  /**
   * A page of boards, most recent first: `owned` (your dashboard: saved, not deleted), `shared`
   * (boards other people invited you to) or `deleted` (yours, newest deletion first). `q`
   * searches names.
   */
  app.get(
    '/boards',
    {
      onRequest: app.authenticateGuest,
      schema: { querystring: BoardListQuery, response: { 200: pageOf(BoardSummary) } },
    },
    async (req) => {
      const user = currentUser(req);
      const scope = req.query.scope ?? 'owned';
      const target = req.query.collection;
      const folder = scope === 'owned' && target && target !== 'root' ? target : null;
      if (user.isAnonymous && !folder)
        throw new HttpError(401, 'unauthorized', 'Sign in to continue.');
      await ensureProfile(db, user);
      const limit = req.query.limit ?? 24;
      const after = decodeCursor(req.query.cursor);
      // The Shared tab groups inherited grants by collection. Text search also finds
      // their individual boards, even if the person has never opened one.
      const inherited = sql`exists (
        select 1 from collections c join collection_members cm on cm.collection_id=c.id
        where c.id=${boards.collectionId} and c.owner_id=${boards.ownerId}
          and cm.user_id=${user.id}
      )`;
      const searchShared = scope === 'shared' && !!req.query.q;
      const sortKey =
        scope === 'deleted'
          ? sql`${boards.archivedAt}`
          : scope === 'shared'
            ? sql`coalesce(${boards.lastSessionAt}, ${boardMembers.joinedAt}, ${boards.savedAt})`
            : sql`coalesce(${boards.lastSessionAt}, ${boards.savedAt})`;
      const scoped = and(
        // Reading rooms live with books, not on the boards pages.
        eq(boards.kind, 'board'),
        scope === 'shared'
          ? and(
              or(eq(boardMembers.role, 'participant'), searchShared ? inherited : undefined),
              isNull(boards.archivedAt),
            )
          : scope === 'deleted'
            ? and(eq(boards.ownerId, user.id), isNotNull(boards.archivedAt))
            : and(
                folder
                  ? and(eq(boards.collectionId, folder), or(eq(boards.ownerId, user.id), inherited))
                  : eq(boards.ownerId, user.id),
                target === 'root' ? isNull(boards.collectionId) : undefined,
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
          collectionId: boards.collectionId,
          collectionTitle:
            scope === 'owned' && !folder
              ? sql<
                  string | null
                >`(select c.title from collections c where c.id="boards"."collection_id" and c.owner_id="boards"."owner_id")`
              : sql<null>`null`,
          savedAt: boards.savedAt,
          createdAt: boards.createdAt,
          lastSessionAt: boards.lastSessionAt,
          archivedAt: boards.archivedAt,
          previewKey: boards.previewKey,
          allowCloning: boards.allowCloning,
          sort: sql<string>`${sortKey}::text`,
          // Written out by hand: inside a select list Drizzle drops the table from column
          // names, so `sessions.board_id = boards.id` would compare the subquery with itself.
          sessionCount: FEATURES.recordings
            ? sql<number>`(select count(*)::int from "sessions" s where s.board_id = "boards"."id" and s.ended_at is not null)`
            : sql<number>`0`,
          memberCount:
            scope === 'shared'
              ? sql<number>`0`
              : sql<number>`case when ${boards.ownerId}=${user.id} then (select count(*)::int + 1 from invitations m where m.board_id = "boards"."id") else 0 end`,
          ownerName: sql<
            string | null
          >`(select p.display_name from "profiles" p where p.id = "boards"."owner_id")`,
        })
        .from(boards);
      const rows = await (scope === 'shared'
        ? base.leftJoin(
            boardMembers,
            and(eq(boardMembers.boardId, boards.id), eq(boardMembers.userId, user.id)),
          )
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
            allowCloning: r.allowCloning,
            title: r.title,
            collectionTitle: r.collectionTitle,
            collectionId: scope === 'shared' ? undefined : r.collectionId,
            savedAt: (r.savedAt ?? r.createdAt).toISOString(),
            lastSessionAt: FEATURES.recordings ? (r.lastSessionAt?.toISOString() ?? null) : null,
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
      schema: { body: CreateBoardBody, response: { 200: BoardSummary } },
    },
    async (req) => {
      const user = currentUser(req);
      await ensureProfile(db, user);
      const board = await db.transaction(async (tx) => {
        if (req.body.collectionId)
          await checkTarget(
            tx,
            user.id,
            req.body.collectionId,
            req.body.expectedSharing,
            req.body.expectedCloning,
            req.body.expectedInvites,
          );
        const [b] = await tx
          .insert(boards)
          .values({
            ownerId: user.id,
            title: req.body.title,
            collectionId: req.body.collectionId,
            savedAt: new Date(),
          })
          .returning();
        if (!b) throw new HttpError(500, 'internal', 'Could not create the board.');
        await tx.insert(boardMembers).values({ boardId: b.id, userId: user.id, role: 'owner' });
        return b;
      });
      return {
        id: board.id,
        title: board.title,
        collectionId: board.collectionId,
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
      const { board, canEdit } = await requireBoard(db, req.params.id, user.id);
      if (!canEdit) throw new HttpError(403, 'view_only', 'The board is view-only right now.');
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

  /** A cleared drawing should disappear from board cards and collection previews too. */
  app.delete(
    '/boards/:id/preview',
    {
      onRequest: app.authenticateGuest,
      schema: { params: Params },
    },
    async (req) => {
      const { board, canEdit } = await requireBoard(db, req.params.id, currentUser(req).id);
      if (!canEdit) throw new HttpError(403, 'view_only', 'The board is view-only right now.');
      if (board.previewKey) {
        await storage.delete(config.S3_BUCKET_FILES, board.previewKey);
        await db
          .update(boards)
          .set({ previewKey: null, previewAt: null })
          .where(eq(boards.id, board.id));
      }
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
        .where(and(eq(boards.id, req.params.id), enabledBoard, eq(boards.ownerId, user.id)))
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
        .where(and(eq(boards.id, req.params.id), enabledBoard, eq(boards.ownerId, user.id)))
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
        .where(and(eq(boards.id, req.params.id), enabledBoard, eq(boards.ownerId, user.id)))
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
            enabledBoard,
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
      const access = await requireBoard(db, req.params.id, user.id);
      const { board, role } = access;
      // For the sidebar's Recent.
      await db
        .update(boardMembers)
        .set({ openedAt: new Date() })
        .where(and(eq(boardMembers.boardId, board.id), eq(boardMembers.userId, user.id)));
      return view(board, role, access);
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
      if (existing?.direct) return view(existing.board, existing.role, existing);
      const board = await db.transaction(async (tx) => {
        // Hold a shared lock through insertion so an old token cannot race a reset.
        const [board] = await tx
          .select()
          .from(boards)
          .where(and(eq(boards.id, req.params.id), enabledBoard, isNull(boards.archivedAt)))
          .for('share');
        if (
          !board ||
          (board.kind === 'board' && board.sharing === 'private') ||
          !invites.verify(board.id, board.inviteVersion, req.body.token)
        ) {
          // An expired bookmark must not block a separate collection invitation.
          if (board && existing?.collection) return board;
          throw new HttpError(
            404,
            'invalid_invite',
            'This link has expired. Ask the host for a new one.',
          );
        }
        await tx
          .insert(boardMembers)
          .values({ boardId: board.id, userId: user.id, role: 'participant' })
          .onConflictDoNothing();
        return board;
      });
      const access = await requireBoard(db, board.id, user.id);
      return view(access.board, access.role, access);
    },
  );

  const linkSessions = (id: string) =>
    and(
      eq(boardMembers.boardId, id),
      eq(boardMembers.role, 'participant'),
      isNull(boardMembers.invitationId),
    );
  app.post(
    '/boards/:id/invite/reset',
    { onRequest: app.authenticateGuest, schema: { params: Params, response: { 200: Board } } },
    async (req) => {
      const user = currentUser(req);
      const { board, collection } = await requireBoard(db, req.params.id, user.id, 'owner');
      const updated = await db.transaction(async (tx) => {
        const [row] = await tx
          .update(boards)
          .set({ inviteVersion: sql`${boards.inviteVersion} + 1`, updatedAt: new Date() })
          .where(eq(boards.id, board.id))
          .returning();
        if (!row || (row.kind === 'board' && row.sharing === 'private'))
          throw new HttpError(404, 'not_found', 'No active link.');
        if (row.kind === 'board') await tx.delete(boardMembers).where(linkSessions(row.id));
        return row;
      });
      await signal({ action: 'board-access', boardId: board.id });
      return view(updated, 'owner', { collection });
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

  app.get(
    '/boards/:id/members',
    {
      onRequest: app.authenticateGuest,
      schema: { params: Params, querystring: MemberQuery, response: { 200: pageOf(AccessMember) } },
    },
    async (req) => {
      const { board, collection } = await requireBoard(
        db,
        req.params.id,
        currentUser(req).id,
        'owner',
      );
      return memberPage(
        db,
        { boardId: board.id, collectionId: collection?.shared ? collection.id : undefined },
        req.query,
      );
    },
  );

  app.post(
    '/boards/:id/access/revoke',
    {
      onRequest: app.authenticateGuest,
      schema: {
        params: Params,
        body: z.object({ detachFrom: Uuid.nullable() }),
        response: { 200: Board },
      },
    },
    async (req) => {
      const userId = currentUser(req).id;
      const { board } = await requireBoard(db, req.params.id, userId, 'owner');
      const changed = () =>
        new HttpError(
          409,
          'sharing_changed',
          'Collection access changed. Reload the board and check before revoking.',
        );
      const updated = await db.transaction(async (tx) => {
        // Lock in the same order as a move. Never detach a newly shared board without confirmation.
        const [folder] = board.collectionId
          ? await tx
              .select()
              .from(collections)
              .where(and(eq(collections.id, board.collectionId), eq(collections.ownerId, userId)))
              .for('share')
          : [];
        const [named] = folder
          ? await tx
              .select({ id: invitations.id })
              .from(invitations)
              .where(eq(invitations.collectionId, folder.id))
              .limit(1)
          : [];
        const detach = folder && (named || folder.sharing !== 'private') ? folder.id : null;
        if (detach !== req.body.detachFrom) throw changed();
        const [row] = await tx
          .update(boards)
          .set({
            inviteVersion: sql`${boards.inviteVersion} + 1`,
            sharing: 'private',
            allowCloning: false,
            collectionId: detach ? null : board.collectionId,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(boards.id, board.id),
              eq(boards.ownerId, userId),
              isNull(boards.archivedAt),
              board.collectionId
                ? eq(boards.collectionId, board.collectionId)
                : isNull(boards.collectionId),
            ),
          )
          .returning();
        if (!row) throw changed();
        await tx.delete(invitations).where(eq(invitations.boardId, board.id));
        await tx
          .delete(boardMembers)
          .where(and(eq(boardMembers.boardId, board.id), eq(boardMembers.role, 'participant')));
        return row;
      });
      await signal({ action: 'board-access', boardId: board.id });
      const access = await requireBoard(db, board.id, userId, 'owner');
      return view(updated, 'owner', access);
    },
  );

  /** Owner settings. Link roles and email invitations are independent. */
  app.patch(
    '/boards/:id/settings',
    {
      onRequest: app.authenticateGuest,
      schema: { params: Params, body: BoardSettingsBody, response: { 200: Board } },
    },
    async (req) => {
      const user = currentUser(req);
      const { board, collection } = await requireBoard(db, req.params.id, user.id, 'owner');
      const sharing = req.body.sharing;
      const updated = await db.transaction(async (tx) => {
        const [row] = await tx
          .update(boards)
          .set({
            ...req.body,
            ...(sharing ? { everyoneCanDraw: true } : {}),
            ...(sharing === 'private' ? { inviteVersion: sql`${boards.inviteVersion} + 1` } : {}),
            updatedAt: new Date(),
          })
          .where(eq(boards.id, board.id))
          .returning();
        if (sharing === 'private') await tx.delete(boardMembers).where(linkSessions(board.id));
        return row;
      });
      if (sharing) await signal({ action: 'board-access', boardId: board.id });
      if (req.body.allowCloning !== undefined)
        await signal({ boardId: board.id, action: 'cloning', allowCloning: req.body.allowCloning });
      if (!sharing && req.body.everyoneCanDraw !== undefined)
        await signal({
          boardId: board.id,
          action: 'settings',
          everyoneCanDraw: req.body.everyoneCanDraw,
        });
      return view(updated ?? board, 'owner', { collection });
    },
  );

  /**
   * Ask one person (or everyone but the owner) to mute. Like Meet and Zoom, they can unmute
   * themselves; removing someone is the hard stop.
   */
  if (FEATURES.audioCalls)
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
    {
      onRequest: app.authenticateGuest,
      schema: { params: Params.extend({ userId: Uuid }) },
    },
    async (req) => {
      const user = currentUser(req);
      const access = await requireBoard(db, req.params.id, user.id);
      const self = req.params.userId === user.id;
      if (self ? access.role === 'owner' : access.role !== 'owner')
        throw new HttpError(403, 'forbidden', 'You cannot remove this person.');
      const target = await boardAccess(db, req.params.id, req.params.userId);
      if (target && !target.direct)
        throw new HttpError(
          409,
          'collection_access',
          'This person joined through the collection. Manage access from the collection.',
        );
      await db.transaction(async (tx) => {
        await tx
          .delete(invitations)
          .where(
            and(eq(invitations.boardId, req.params.id), eq(invitations.userId, req.params.userId)),
          );
        await tx
          .delete(boardMembers)
          .where(
            and(
              eq(boardMembers.boardId, req.params.id),
              eq(boardMembers.userId, req.params.userId),
              eq(boardMembers.role, 'participant'),
            ),
          );
      });
      await signal({ boardId: req.params.id, action: 'board-access', userId: req.params.userId });
      return { ok: true };
    },
  );
};
