import {
  and,
  boards,
  collectionMembers,
  collections,
  type Db,
  desc,
  eq,
  invitations,
  isNotNull,
  isNull,
  ne,
  or,
  profiles,
  sql,
} from '@mentroo/db';
import {
  AccessMember,
  BoardTitleBody,
  Collection,
  CollectionSharing,
  CollectionTarget,
  JoinBoardBody,
  MemberQuery,
  PEOPLE_CHANNEL,
  type PeopleSignal,
  pageOf,
  Uuid,
} from '@mentroo/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { currentUser, ensureProfile } from '../access';
import { HttpError } from '../app';
import { memberPage } from '../members';

const params = z.object({ id: Uuid });
const owned = (id: string, userId: string) =>
  and(eq(collections.id, id), eq(collections.ownerId, userId));
const missing = () =>
  new HttpError(404, 'not_found', 'This collection is unavailable. Check the link with its owner.');

// Serialize with sharing changes so a stale private destination can't disclose a board.
export async function checkTarget(
  tx: Pick<Db, 'select'>,
  userId: string,
  id: string,
  expected: Collection['sharing'] = 'private',
  cloning = false,
  expectedInvites = false,
) {
  const [row] = await tx.select().from(collections).where(owned(id, userId)).for('share');
  if (!row) throw missing();
  const [named] = await tx
    .select({ id: invitations.id })
    .from(invitations)
    .where(eq(invitations.collectionId, id))
    .limit(1);
  if (!!named !== expectedInvites || row.sharing !== expected || row.allowCloning !== cloning)
    throw new HttpError(
      409,
      'sharing_changed',
      'Sharing changed. Refresh and check who will have access.',
    );
}

export const collectionRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, config, invites, redis } = app.deps;
  const inviteUrl = (c: typeof collections.$inferSelect) =>
    `${config.WEB_URL.replace(/\/+$/, '')}/dashboard/collection?id=${c.id}#i=${invites.token(`collection:${c.id}`, c.inviteVersion)}`;
  function invalidate(collectionId: string, filter: { boardId?: string; userId?: string } = {}) {
    const signal: PeopleSignal = { action: 'collection', collectionId, ...filter };
    return redis.publish(PEOPLE_CHANNEL, JSON.stringify(signal));
  }
  async function list(userId: string, id?: string): Promise<Collection[]> {
    const rows = await db
      .select({
        c: collections,
        hasInvites: sql<boolean>`exists(select 1 from invitations where collection_id="collections"."id")`,
        permission: sql<
          'viewer' | 'editor' | null
        >`(select permission from invitations where id=collection_members.invitation_id)`,
        ownerName: profiles.displayName,
        previewKey: id
          ? sql<null>`null`
          : sql<
              string | null
            >`(select b.preview_key from boards b where b.collection_id="collections"."id" and b.archived_at is null and b.saved_at is not null and b.kind='board' and b.preview_key is not null order by b.preview_at desc limit 1)`,
        boardCount: sql<number>`(select count(*)::int from boards b where b.collection_id = "collections"."id" and b.archived_at is null and b.saved_at is not null and b.kind='board')`,
      })
      .from(collections)
      .innerJoin(profiles, eq(profiles.id, collections.ownerId))
      .leftJoin(
        collectionMembers,
        and(
          eq(collectionMembers.collectionId, collections.id),
          eq(collectionMembers.userId, userId),
        ),
      )
      .where(
        and(
          id ? eq(collections.id, id) : undefined,
          or(eq(collections.ownerId, userId), isNotNull(collectionMembers.userId)),
        ),
      )
      .orderBy(desc(collections.createdAt));
    return Promise.all(
      rows.map(async ({ c, hasInvites, permission, ownerName, boardCount, previewKey }) => {
        const owner = c.ownerId === userId;
        return {
          id: c.id,
          title: c.title,
          sharing: permission ?? c.sharing,
          hasInvites: owner ? hasInvites : undefined,
          allowCloning: c.allowCloning,
          owner,
          ownerName,
          boardCount,
          previewUrl: previewKey
            ? await app.deps.storage.signedUrl(config.S3_BUCKET_FILES, previewKey, 6 * 3600)
            : null,
          inviteUrl: owner && c.sharing !== 'private' ? inviteUrl(c) : null,
        };
      }),
    );
  }
  async function get(userId: string, id: string) {
    const [item] = await list(userId, id);
    if (!item) throw missing();
    return item;
  }
  app.get(
    '/collections',
    { onRequest: app.authenticate, schema: { response: { 200: z.array(Collection) } } },
    (req) => list(currentUser(req).id),
  );
  app.get(
    '/collections/:id',
    { onRequest: app.authenticateGuest, schema: { params, response: { 200: Collection } } },
    (req) => get(currentUser(req).id, req.params.id),
  );
  app.post(
    '/collections',
    {
      onRequest: app.authenticate,
      schema: { body: BoardTitleBody, response: { 200: Collection } },
    },
    async (req) => {
      const user = currentUser(req);
      await ensureProfile(db, user);
      const [row] = await db
        .insert(collections)
        .values({ ownerId: user.id, title: req.body.title })
        .returning();
      if (!row) throw new HttpError(500, 'internal', 'Could not create collection.');
      return get(user.id, row.id);
    },
  );
  app.post(
    '/collections/:id/join',
    {
      onRequest: app.authenticateGuest,
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
      schema: { params, body: JoinBoardBody, response: { 200: Collection } },
    },
    async (req) => {
      const user = currentUser(req);
      const { id } = req.params;
      await ensureProfile(db, user);
      const inserted = await db.transaction(async (tx) => {
        const [row] = await tx
          .select()
          .from(collections)
          .where(eq(collections.id, id))
          .for('share');
        if (!row) throw missing();
        // A saved bookmark may have an expired token. Only a current token can add
        // a member. get() below still requires ownership or an existing membership.
        if (
          row.sharing !== 'private' &&
          row.ownerId !== user.id &&
          invites.verify(`collection:${id}`, row.inviteVersion, req.body.token)
        )
          return tx
            .insert(collectionMembers)
            .values({ collectionId: id, userId: user.id })
            .onConflictDoNothing()
            .returning();
      });
      if (inserted?.length) await invalidate(id, { userId: user.id });
      return get(user.id, id);
    },
  );
  app.get(
    '/collections/:id/members',
    {
      onRequest: app.authenticate,
      schema: { params, querystring: MemberQuery, response: { 200: pageOf(AccessMember) } },
    },
    async (req) => {
      const [folder] = await db
        .select({ id: collections.id })
        .from(collections)
        .where(owned(req.params.id, currentUser(req).id));
      if (!folder) throw missing();
      return memberPage(db, { collectionId: folder.id }, req.query);
    },
  );
  app.post(
    '/collections/:id/invite/reset',
    {
      onRequest: app.authenticate,
      schema: { params, response: { 200: Collection } },
    },
    async (req) => {
      const userId = currentUser(req).id;
      const { id } = req.params;
      await db.transaction(async (tx) => {
        const [folder] = await tx
          .update(collections)
          .set({ inviteVersion: sql`${collections.inviteVersion} + 1` })
          .where(and(owned(id, userId), ne(collections.sharing, 'private')))
          .returning();
        if (!folder) throw missing();
        await tx
          .delete(collectionMembers)
          .where(
            and(eq(collectionMembers.collectionId, id), isNull(collectionMembers.invitationId)),
          );
      });
      await invalidate(id);
      return get(userId, id);
    },
  );
  app.post(
    '/collections/:id/access/revoke',
    { onRequest: app.authenticate, schema: { params, response: { 200: Collection } } },
    async (req) => {
      const { id } = req.params;
      const userId = currentUser(req).id;
      await db.transaction(async (tx) => {
        const [row] = await tx
          .update(collections)
          .set({
            sharing: 'private',
            allowCloning: false,
            inviteVersion: sql`${collections.inviteVersion}+1`,
          })
          .where(owned(id, userId))
          .returning();
        if (!row) throw missing();
        await tx.delete(invitations).where(eq(invitations.collectionId, id));
        await tx.delete(collectionMembers).where(eq(collectionMembers.collectionId, id));
      });
      await invalidate(id);
      return get(userId, id);
    },
  );
  app.patch(
    '/collections/:id',
    {
      onRequest: app.authenticate,
      schema: {
        params,
        body: z.union([
          BoardTitleBody,
          z.object({ sharing: CollectionSharing, allowCloning: z.boolean().optional() }),
          z.object({ allowCloning: z.boolean() }).strict(),
        ]),
        response: { 200: Collection },
      },
    },
    async (req) => {
      const userId = currentUser(req).id;
      const { id } = req.params;
      const body = req.body;
      await db.transaction(async (tx) => {
        const [row] = await tx
          .update(collections)
          .set(
            'title' in body
              ? { title: body.title }
              : !('sharing' in body)
                ? { allowCloning: body.allowCloning }
                : {
                    sharing: body.sharing,
                    allowCloning:
                      body.allowCloning ?? (body.sharing === 'private' ? false : undefined),
                    inviteVersion:
                      body.sharing === 'private' ? sql`${collections.inviteVersion}+1` : undefined,
                  },
          )
          .where(owned(id, userId))
          .returning();
        if (!row) throw missing();
        if ('sharing' in body && row.sharing === 'private')
          await tx
            .delete(collectionMembers)
            .where(
              and(eq(collectionMembers.collectionId, id), isNull(collectionMembers.invitationId)),
            );
      });
      if ('sharing' in body) await invalidate(id);
      return get(userId, id);
    },
  );
  app.delete(
    '/collections/:id',
    { onRequest: app.authenticate, schema: { params } },
    async (req) => {
      const { id } = req.params;
      const [row] = await db
        .delete(collections)
        .where(owned(id, currentUser(req).id))
        .returning();
      if (!row) throw missing();
      await invalidate(id);
      return { ok: true };
    },
  );
  app.delete(
    '/collections/:id/membership',
    { onRequest: app.authenticateGuest, schema: { params } },
    async (req) => {
      const { id } = req.params;
      const userId = currentUser(req).id;
      await db.transaction(async (tx) => {
        await tx
          .delete(invitations)
          .where(and(eq(invitations.collectionId, id), eq(invitations.userId, userId)));
        await tx
          .delete(collectionMembers)
          .where(and(eq(collectionMembers.collectionId, id), eq(collectionMembers.userId, userId)));
      });
      await invalidate(id, { userId });
      return { ok: true };
    },
  );
  app.patch(
    '/boards/:id/collection',
    { onRequest: app.authenticate, schema: { params, body: CollectionTarget } },
    async (req) => {
      const { id } = req.params;
      const userId = currentUser(req).id;
      const { collectionId, expectedSharing } = req.body;
      const previous = await db.transaction(async (tx) => {
        if (collectionId)
          await checkTarget(
            tx,
            userId,
            collectionId,
            expectedSharing,
            req.body.expectedCloning,
            req.body.expectedInvites,
          );
        const [board] = await tx
          .select()
          .from(boards)
          .where(
            and(
              eq(boards.id, id),
              eq(boards.ownerId, userId),
              isNull(boards.archivedAt),
              isNotNull(boards.savedAt),
              eq(boards.kind, 'board'),
            ),
          )
          .for('update');
        if (!board) throw new HttpError(404, 'not_found', 'Board not found.');
        await tx.update(boards).set({ collectionId }).where(eq(boards.id, id));
        return board.collectionId;
      });
      if (previous !== collectionId)
        await redis.publish(
          PEOPLE_CHANNEL,
          JSON.stringify({ action: 'board-access', boardId: id } satisfies PeopleSignal),
        );
      return { ok: true };
    },
  );
};
