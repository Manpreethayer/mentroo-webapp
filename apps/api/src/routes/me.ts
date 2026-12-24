import {
  agreements,
  and,
  boardMembers,
  boards,
  bookNotebooks,
  books,
  collectionMembers,
  collections,
  eq,
  invitations,
  isNotNull,
  ne,
  pageDrafts,
  profiles,
  publicPages,
} from '@mentroo/db';
import {
  AGREEMENT_VERSION,
  Me,
  PEOPLE_CHANNEL,
  type PeopleSignal,
  UpdateMeBody,
} from '@mentroo/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { currentUser, ensureProfile } from '../access';
import { closeBoards } from '../cleanup';
import { deleteBooks } from './books';

export const meRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.deps;

  app.post(
    '/me/agreement',
    {
      onRequest: app.authenticateGuest,
      schema: {
        body: z.strictObject({
          version: z.literal(AGREEMENT_VERSION),
          adult: z.literal(true),
          acceptTerms: z.literal(true),
          readPrivacy: z.literal(true),
        }),
      },
    },
    async (req) => {
      const user = currentUser(req);
      await ensureProfile(db, user);
      await db
        .insert(agreements)
        .values({ userId: user.id, version: req.body.version })
        .onConflictDoNothing();
      return { ok: true };
    },
  );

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
   * contents and recordings are queued for batched cleanup and retried after storage failures.
   */
  app.delete(
    '/me',
    {
      onRequest: app.authenticateGuest,
      schema: { response: { 200: z.object({ ok: z.literal(true) }) } },
    },
    async (req) => {
      const user = currentUser(req);
      // The profile outlives the sign-in until deferred board cleanup. Remove
      // collection links and memberships here instead of relying on profile cascades.
      const owned = await db.transaction(async (tx) => {
        await tx.delete(agreements).where(eq(agreements.userId, user.id));
        await tx.delete(publicPages).where(eq(publicPages.ownerId, user.id));
        await tx.delete(pageDrafts).where(eq(pageDrafts.ownerId, user.id));
        const archived = await tx
          .update(boards)
          .set({ archivedAt: new Date(0) })
          .where(eq(boards.ownerId, user.id))
          .returning({ id: boards.id });
        await tx
          .delete(boardMembers)
          .where(and(eq(boardMembers.userId, user.id), ne(boardMembers.role, 'owner')));
        await tx.delete(invitations).where(eq(invitations.userId, user.id));
        await tx.delete(collectionMembers).where(eq(collectionMembers.userId, user.id));
        await tx.delete(collections).where(eq(collections.ownerId, user.id));
        return archived;
      });
      await closeBoards(
        app.deps,
        owned.map((b) => b.id),
      );
      await app.deps.storage.deletePrefix(app.deps.config.S3_BUCKET_FILES, `pages/${user.id}/`);
      await app.deps.redis.publish(
        PEOPLE_CHANNEL,
        JSON.stringify({ action: 'account-deleted', userId: user.id } satisfies PeopleSignal),
      );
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
