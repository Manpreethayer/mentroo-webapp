import { and, boards, collections, type Db, eq, invitations, isNull, profiles } from '@mentroo/db';
import { InvitePerson, Permission, Uuid } from '@mentroo/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { createTransport } from 'nodemailer';
import { z } from 'zod';
import { currentUser } from '../access';
import { HttpError } from '../app';
import { invitationEmail } from '../email';
import { refreshAccess } from '../members';

const params = z.object({ id: Uuid });
const person = params.extend({ invite: Uuid });
const missing = () => new HttpError(404, 'not_found', 'Invitation unavailable.');
export const invitationRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, config } = app.deps;
  const local = config.NODE_ENV === 'development';
  const smtp = config.INVITE_SMTP_URL ?? (local ? 'smtp://127.0.0.1:55325' : undefined);
  const from = config.INVITE_FROM ?? (local ? 'invites@mentroo.local' : undefined);
  const mail =
    smtp && from
      ? createTransport({
          url: smtp,
          connectionTimeout: 6000,
          socketTimeout: 9000,
          requireTLS: config.NODE_ENV === 'production',
        })
      : null;

  for (const kind of ['boards', 'collections'] as const) {
    const board = kind === 'boards';
    const path = `/${kind}/:id/invitations`;
    const key = board ? invitations.boardId : invitations.collectionId;
    const owned = async (id: string, owner: string, tx?: Pick<Db, 'select'>) => {
      const resource = board ? boards : collections;
      const query = (tx ?? db)
        .select({ title: resource.title, ownerName: profiles.displayName })
        .from(resource)
        .innerJoin(profiles, eq(profiles.id, resource.ownerId))
        .where(
          and(
            eq(resource.id, id),
            eq(resource.ownerId, owner),
            board ? eq(boards.kind, 'board') : undefined,
            board ? isNull(boards.archivedAt) : undefined,
          ),
        );
      // Serialize invitation creation with revoke and collection moves.
      const [item] = await (tx ? query.for('update', { of: resource }) : query);
      if (!item) throw missing();
      return item;
    };
    app.post(
      path,
      {
        onRequest: app.authenticate,
        config: { rateLimit: { max: 20, timeWindow: '1 hour' } },
        schema: { params, body: InvitePerson },
      },
      async (req) => {
        const user = currentUser(req);
        const { id } = req.params;
        const { email, permission } = req.body;
        if (email === user.email?.toLowerCase())
          throw new HttpError(400, 'owner', 'You already own this item.');
        const item = await db.transaction(async (tx) => {
          const resource = await owned(id, user.id, tx);
          const [grant] = await tx
            .insert(invitations)
            .values({
              boardId: board ? id : null,
              collectionId: board ? null : id,
              email,
              permission,
            })
            .onConflictDoNothing()
            .returning({ id: invitations.id });
          return grant ? resource : null;
        });
        if (!item)
          throw new HttpError(
            409,
            'duplicate',
            'Already invited. Change their role in People with access.',
          );
        // A notification failure never silently undoes or duplicates a permission.
        let sent = false;
        if (mail && from) {
          try {
            await mail.sendMail({
              from: { name: 'Mentroo', address: from },
              replyTo: { name: 'Mentroo Support', address: config.INVITE_REPLY_TO },
              to: email,
              ...invitationEmail({
                ...item,
                webUrl: config.WEB_URL,
                kind: board ? 'board' : 'collection',
                id,
                permission,
              }),
            });
            sent = true;
          } catch {
            req.log.warn('Invitation saved but email delivery failed');
          }
        }
        return { sent };
      },
    );
    app.patch(
      `${path}/:invite`,
      {
        onRequest: app.authenticate,
        schema: { params: person, body: z.object({ permission: Permission }) },
      },
      async (req) => {
        const { id, invite } = req.params;
        await owned(id, currentUser(req).id);
        const [grant] = await db
          .update(invitations)
          .set({ permission: req.body.permission })
          .where(and(eq(key, id), eq(invitations.id, invite)))
          .returning();
        if (!grant) throw missing();
        await refreshAccess(app.deps, grant);
        return { ok: true };
      },
    );
    app.delete(
      `${path}/:invite`,
      { onRequest: app.authenticate, schema: { params: person } },
      async (req) => {
        const { id, invite } = req.params;
        await owned(id, currentUser(req).id);
        const [grant] = await db
          .delete(invitations)
          .where(and(eq(key, id), eq(invitations.id, invite)))
          .returning();
        if (!grant) throw missing();
        await refreshAccess(app.deps, grant);
        return { ok: true };
      },
    );
  }
};
