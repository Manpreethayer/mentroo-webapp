import {
  and,
  boardMembers,
  boards,
  bookNotebooks,
  books,
  eq,
  isNotNull,
  ne,
  profiles,
} from '@mentroo/db';
import { Me, UpdateMeBody } from '@mentroo/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { currentUser, ensureProfile } from '../access';
import { closeBoards } from '../cleanup';
import { deleteBooks } from './books';

export const meRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.deps;

  app.get(
    '/me',
    { onRequest: app.authenticateGuest, schema: { response: { 200: Me } } },
    async (req) => {
      const user = currentUser(req);
      const profile = await ensureProfile(db, user);
      // A guest who signed in (linked an identity) keeps their id: their quick boards stop expiring.
      if (!user.isAnonymous)
        await db
          .update(boards)
          .set({ expiresAt: null })
          .where(and(eq(boards.ownerId, user.id), isNotNull(boards.expiresAt)));
      return {
        id: user.id,
        displayName: profile.displayName,
        isGuest: user.isAnonymous,
        email: user.email,
      };
    },
  );

  app.patch(
    '/me',
    { onRequest: app.authenticateGuest, schema: { body: UpdateMeBody, response: { 200: Me } } },
    async (req) => {
      const user = currentUser(req);
      await ensureProfile(db, user);
      const [row] = await db
        .update(profiles)
        .set({ displayName: req.body.displayName })
        .where(eq(profiles.id, user.id))
        .returning();
      return {
        id: user.id,
        displayName: row?.displayName ?? req.body.displayName,
        isGuest: user.isAnonymous,
        email: user.email,
      };
    },
  );

  /**
   * Delete the account. Sign-in stops working at once, as do the person's boards; the boards'
   * contents and recordings are erased within a few minutes (cleanup.ts), however many there are.
   */
  app.delete(
    '/me',
    {
      onRequest: app.authenticateGuest,
      schema: { response: { 200: z.object({ ok: z.literal(true) }) } },
    },
    async (req) => {
      const user = currentUser(req);
      const owned = await db
        .update(boards)
        // Long past the time deleted boards can be restored, so the next cleanup takes them.
        .set({ archivedAt: new Date(0) })
        .where(eq(boards.ownerId, user.id))
        .returning({ id: boards.id });
      await closeBoards(
        app.deps,
        owned.map((b) => b.id),
      );
      await db
        .delete(boardMembers)
        .where(and(eq(boardMembers.userId, user.id), ne(boardMembers.role, 'owner')));
      // Their library, and their private notes and flashcards on other people's books.
      await deleteBooks(app.deps, await db.select().from(books).where(eq(books.ownerId, user.id)));
      await db.delete(bookNotebooks).where(eq(bookNotebooks.userId, user.id));
      await db
        .update(profiles)
        .set({ displayName: 'Deleted user' })
        .where(eq(profiles.id, user.id));
      await app.deps.deleteSignIn(user.id);
      return { ok: true as const };
    },
  );
};
