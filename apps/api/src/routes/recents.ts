import {
  and,
  boardMembers,
  boards,
  books,
  desc,
  eq,
  isNotNull,
  isNull,
  ne,
  or,
  profiles,
  sql,
} from '@mentroo/db';
import { FEATURES, LIMITS, RecentItem } from '@mentroo/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { currentUser, enabledBoard } from '../access';

/**
 * The sidebar's Recent: drawing boards and books you opened lately, newest first, labelled.
 * Your own books open on their page; someone else's open in the reading room you were invited
 * to. Everything else is on the Boards and Books pages.
 */
export const recentRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.deps;

  app.get(
    '/recents',
    {
      onRequest: app.authenticateGuest,
      schema: {
        querystring: z.object({
          limit: z.coerce.number().int().min(1).max(LIMITS.recents).optional(),
        }),
        response: { 200: z.array(RecentItem) },
      },
    },
    async (req, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      const user = currentUser(req);
      const limit = req.query.limit ?? LIMITS.recents;
      const boardAt = sql<Date>`coalesce(${boardMembers.openedAt}, ${boardMembers.joinedAt})`;
      const onBoards = await db
        .select({
          id: boards.id,
          kind: boards.kind,
          title: boards.title,
          ownerId: boards.ownerId,
          collectionId: boards.collectionId,
          allowCloning: boards.allowCloning,
          ownerName: profiles.displayName,
          at: boardAt,
        })
        .from(boardMembers)
        .innerJoin(boards, eq(boards.id, boardMembers.boardId))
        .innerJoin(profiles, eq(profiles.id, boards.ownerId))
        .where(
          and(
            eq(boardMembers.userId, user.id),
            enabledBoard,
            isNull(boards.archivedAt),
            // Match direct access in resolveBoardAccess even for old link memberships.
            or(
              eq(boardMembers.role, 'owner'),
              eq(boards.kind, 'reading'),
              isNotNull(boardMembers.invitationId),
              ne(boards.sharing, 'private'),
            ),
          ),
        )
        .orderBy(desc(boardAt))
        .limit(limit);
      const bookAt = sql<Date>`coalesce(${books.openedAt}, ${books.createdAt})`;
      const mine = !FEATURES.books
        ? []
        : await db
            .select({ id: books.id, title: books.name, at: bookAt })
            .from(books)
            .where(and(eq(books.ownerId, user.id), eq(books.ready, true)))
            .orderBy(desc(bookAt))
            .limit(limit);

      const items: RecentItem[] = [
        ...onBoards
          // Your own reading rooms: your book stands for them.
          .filter((b) => b.kind === 'board' || b.ownerId !== user.id)
          .map((b) => ({
            kind: b.kind === 'reading' ? ('book' as const) : ('board' as const),
            id: b.id,
            title: b.title,
            href: `/b/${b.id}`,
            at: new Date(b.at).toISOString(),
            ownerName: b.ownerId === user.id ? null : b.ownerName,
            collectionId: b.ownerId === user.id ? b.collectionId : undefined,
            allowCloning: b.allowCloning,
          })),
        ...mine.map((b) => ({
          kind: 'book' as const,
          id: b.id,
          title: b.title,
          href: `/read/${b.id}`,
          at: new Date(b.at).toISOString(),
          ownerName: null,
        })),
      ];
      return items.sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, limit);
    },
  );
};
