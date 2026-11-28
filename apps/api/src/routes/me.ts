import { and, boards, eq, isNotNull, profiles } from '@mentroo/db';
import { Me, UpdateMeBody } from '@mentroo/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { currentUser, ensureProfile } from '../access';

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
};
