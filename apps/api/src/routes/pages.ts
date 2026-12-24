import { isDeepStrictEqual } from 'node:util';
import {
  and,
  asc,
  boardDocs,
  boardFiles,
  boards,
  collections,
  type Db,
  eq,
  inArray,
  isNotNull,
  isNull,
  or,
  pageDrafts,
  profiles,
  publicPages,
  sql,
} from '@mentroo/db';
import {
  DOC,
  type PageDraft,
  type PageEditor,
  PageHandle,
  type PageWork,
  PageWriteRequest,
  type PublicPage,
  pageDraftFor,
  Uuid,
  type WorkCard,
} from '@mentroo/shared';
import { copyDrawing } from '@mentroo/shared/constants';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import * as Y from 'yjs';
import { z } from 'zod';
import { currentUser, ensureProfile } from '../access';
import { HttpError } from '../app';
import { pageImageRoutes, queueUnusedImages, thumbnailUrls } from '../page-images';
import { PageEvent, readInsights, recordActivity } from '../page-insights';

type Reader = Pick<Db, 'select'>;
type Selection = PageWork & { boardIds: string[] };
type Published = Omit<PublicPage, 'work' | 'photo' | 'version' | 'thumbnails'> & {
  work: Selection[];
};

// Use the same projection for publishing and for comparing a saved draft.
// Hidden links and unused preview fields must stay private in both cases.
function visibleProfile({ photo: _photo, work: _work, links, ...profile }: PageDraft) {
  return {
    ...profile,
    links: links
      .filter((link) => !link.hidden)
      .map(({ thumbnail, caption, ...link }) => ({
        ...link,
        ...(link.display === 'rich' && thumbnail !== undefined && { thumbnail }),
        ...(link.display !== 'compact' && caption !== undefined && { caption }),
      })),
  };
}

function differsFromLive(draft: PageDraft, { work, ...profile }: Published) {
  // Membership snapshots change only on explicit publication.
  return (
    !isDeepStrictEqual(
      draft.work,
      work.map(({ id, kind }) => ({ id, kind })),
    ) || !isDeepStrictEqual(visibleProfile(draft), profile)
  );
}

const missing = () => new HttpError(404, 'not_found', 'Page or work unavailable.');
const conflict = () =>
  new HttpError(409, 'changed', 'This draft has changed in another tab. Reload before saving.');
const handleParams = z.object({ handle: PageHandle });
const active = (owner: string) =>
  and(
    eq(boards.ownerId, owner),
    eq(boards.kind, 'board'),
    isNotNull(boards.savedAt),
    isNull(boards.archivedAt),
  );

// Materialize the membership at publish time. A future private addition to a
// collection must never become public just because the collection was featured.
async function selectWork(db: Reader, owner: string, work: PageWork[]): Promise<Selection[]> {
  if (!work.length) return [];
  const direct = work.filter((w) => w.kind === 'boards').map((w) => w.id);
  const groups = work.filter((w) => w.kind === 'collections').map((w) => w.id);
  const folders = await db
    .select({ id: collections.id })
    .from(collections)
    .where(and(eq(collections.ownerId, owner), inArray(collections.id, groups)));
  const rows = await db
    .select({ id: boards.id, folder: boards.collectionId })
    .from(boards)
    .where(
      and(active(owner), or(inArray(boards.id, direct), inArray(boards.collectionId, groups))),
    );
  return work.map((w) => {
    const boardIds = rows
      .filter((b) => (w.kind === 'boards' ? b.id === w.id : b.folder === w.id))
      .map((b) => b.id);
    if ((w.kind === 'collections' && !folders.some((c) => c.id === w.id)) || !boardIds.length)
      throw new HttpError(
        409,
        'invalid_work',
        'Choose only your own active boards and nonempty collections.',
      );
    return { ...w, boardIds };
  });
}

async function findLive(db: Reader, filter: ReturnType<typeof eq>) {
  const [row] = await db
    .select({
      owner: publicPages.ownerId,
      data: publicPages.data,
      version: publicPages.revision,
      photo: sql<boolean>`${publicPages.photo} is not null`,
    })
    .from(publicPages)
    .where(and(filter, eq(publicPages.visible, true)));
  return row && { ...row, data: row.data as Published };
}

async function live(db: Reader, handle: string) {
  const row = await findLive(db, eq(publicPages.handle, handle));
  if (!row) throw missing();
  return row;
}

type Live = Awaited<ReturnType<typeof live>>;
async function resolveWork(db: Reader, page: Live, selection: Selection[]) {
  if (!selection.length) return [];
  const groups = selection.filter((w) => w.kind === 'collections').map((w) => w.id);
  const [folders, items] = await Promise.all([
    groups.length
      ? db
          .select({
            id: collections.id,
            title: collections.title,
            allowed: collections.allowCloning,
          })
          .from(collections)
          .where(and(eq(collections.ownerId, page.owner), inArray(collections.id, groups)))
      : [],
    db
      .select({
        id: boards.id,
        title: boards.title,
        collectionId: boards.collectionId,
        allowCloning: boards.allowCloning,
        previewKey: boards.previewKey,
      })
      .from(boards)
      .where(
        and(
          active(page.owner),
          inArray(boards.id, Array.from(new Set(selection.flatMap((w) => w.boardIds)))),
        ),
      )
      .orderBy(asc(boards.id)),
  ]);
  return selection.flatMap((w) => {
    const folder = folders.find((c) => c.id === w.id);
    if (w.kind === 'collections' && !folder) return [];
    const ids = new Set(w.boardIds);
    const members = items.filter((b) => ids.has(b.id) && (!folder || b.collectionId === folder.id));
    const first = members[0];
    if (!first) return [];
    return [
      {
        id: w.id,
        kind: w.kind,
        title: folder?.title ?? first.title,
        allowCloning: folder?.allowed ?? first.allowCloning,
        members,
      },
    ];
  });
}

async function featured(db: Reader, handle: string, id: string) {
  const page = await live(db, handle);
  const [item] = await resolveWork(
    db,
    page,
    page.data.work.filter((w) => w.id === id),
  );
  if (!item) throw missing();
  return { item, owner: page.owner };
}

// A public page never grants membership, an invite token or drawing access.
// Cloning checks the current switch AND current publication again before commit.
export async function publicCopySources(
  db: Reader,
  handle: string,
  id: string,
  kind: PageWork['kind'],
) {
  const { item, owner } = await featured(db, handle, id);
  if (item.kind !== kind || !item.allowCloning)
    throw new HttpError(403, 'cloning_disabled', 'Cloning is unavailable.');
  return db
    .select()
    .from(boards)
    .where(
      and(
        active(owner),
        inArray(
          boards.id,
          item.members.map((b) => b.id),
        ),
        kind === 'collections' ? eq(boards.collectionId, id) : eq(boards.allowCloning, true),
      ),
    )
    .orderBy(asc(boards.id));
}

export const pageRoutes: FastifyPluginAsyncZod = async (app) => {
  await app.register(pageImageRoutes);
  const { db, storage, config } = app.deps;
  const image = (key: string | null) =>
    key ? storage.signedUrl(config.S3_BUCKET_FILES, key, 300) : null;
  const read = async (reader: Reader, owner: string): Promise<PageEditor> => {
    const compare = sql`${pageDrafts.revision} <> ${publicPages.revision}`;
    const [row] = await reader
      .select({
        data: pageDrafts.data,
        revision: pageDrafts.revision,
        published: publicPages.handle,
        liveRevision: publicPages.revision,
        liveData: sql<Published | null>`case when ${compare} then ${publicPages.data} end`,
        // Compare in place to avoid downloading a second copy of the portrait.
        // Postgres wraps encoded base64 at 76 characters.
        photoChanged: sql<boolean>`case when ${compare} then
          (${pageDrafts.data}->>'photo') is distinct from
          ('data:image/jpeg;base64,' || replace(encode(${publicPages.photo}, 'base64'), chr(10), ''))
          else false end`,
      })
      .from(pageDrafts)
      .leftJoin(
        publicPages,
        and(eq(publicPages.ownerId, pageDrafts.ownerId), eq(publicPages.visible, true)),
      )
      .where(eq(pageDrafts.ownerId, owner));
    const draft = (row?.data as PageDraft | undefined) ?? null;
    return {
      draft,
      hasUnpublishedChanges: !!(
        draft &&
        row?.liveData &&
        (row.photoChanged || differsFromLive(draft, row.liveData))
      ),
      revision: row?.revision ?? 0,
      published: row?.published ?? null,
      liveRevision: row?.liveRevision ?? null,
    };
  };
  // Public profiles are server-rendered and identical for all visitors. Only
  // signed-in browsers need this check. Never send a draft or an owner ID.
  app.get('/me/page/publication', { onRequest: app.authenticate }, async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const [page] = await db
      .select({ handle: publicPages.handle })
      .from(publicPages)
      .where(and(eq(publicPages.ownerId, currentUser(req).id), eq(publicPages.visible, true)));
    return { handle: page?.handle ?? null };
  });
  app.get('/me/page/insights', { onRequest: app.authenticate }, async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const owner = currentUser(req).id;
    const page = await findLive(db, eq(publicPages.ownerId, owner));
    const work = page ? await resolveWork(db, page, page.data.work) : [];
    return readInsights(db, owner, page?.data, work);
  });
  app.post(
    '/pages/:handle/events',
    {
      schema: { params: handleParams, body: PageEvent },
      bodyLimit: 256,
      config: {
        rateLimit: {
          max: 90,
          timeWindow: '1 minute',
          keyGenerator: (req) => `page-event:${req.ip}`,
        },
      },
    },
    async (req, reply) => {
      const { handle } = req.params;
      const { version, target } = req.body;
      // Never reveal whether a target was accepted or how many clicks it has.
      const page =
        target === 'view' ? undefined : await findLive(db, eq(publicPages.handle, handle));
      const work =
        page?.version === version && target.startsWith('work:')
          ? await resolveWork(
              db,
              page,
              page.data.work.filter((w) => `work:${w.id}` === target),
            )
          : [];
      await recordActivity(
        db,
        handle,
        req.body,
        page?.version === version ? page : undefined,
        work,
      );
      return reply.code(204).send();
    },
  );
  app.get('/me/page', { onRequest: app.authenticate }, async (req, reply) => {
    const owner = currentUser(req).id;
    const editor = await read(db, owner);
    if (editor.draft)
      editor.thumbnails = await thumbnailUrls(app.deps, owner, editor.draft.links, 3600);
    reply.header('Cache-Control', 'private, no-store');
    const refs = editor.draft?.work ?? [];
    if (!refs.length) return editor;
    const groups = refs.filter((w) => w.kind === 'collections').map((w) => w.id);
    const direct = refs.filter((w) => w.kind === 'boards').map((w) => w.id);
    const [folders, items] = await Promise.all([
      db
        .select({ id: collections.id, title: collections.title, allowed: collections.allowCloning })
        .from(collections)
        .where(and(eq(collections.ownerId, owner), inArray(collections.id, groups))),
      db
        .select({
          id: boards.id,
          title: boards.title,
          key: boards.previewKey,
          folder: boards.collectionId,
          allowed: boards.allowCloning,
        })
        .from(boards)
        .where(
          and(active(owner), or(inArray(boards.id, direct), inArray(boards.collectionId, groups))),
        ),
    ]);
    editor.cards = await Promise.all(
      refs.map(async (w) => {
        const matches = items.filter((b) =>
          w.kind === 'boards' ? b.id === w.id : b.folder === w.id,
        );
        const source = w.kind === 'boards' ? matches[0] : folders.find((c) => c.id === w.id);
        return {
          ...w,
          title: source?.title ?? 'Unavailable · Remove this item',
          allowCloning: source?.allowed ?? false,
          count: matches.length,
          previewUrl: await image(matches.find((b) => b.key)?.key ?? null),
        };
      }),
    );
    return editor;
  });
  app.put(
    '/me/page',
    { onRequest: app.authenticate, schema: { body: PageWriteRequest } },
    async (req) => {
      const user = currentUser(req);
      const { id: ownerId } = user;
      const { draft, publish, revision } = req.body;
      if (publish && (!draft.handle || !draft.name))
        throw new HttpError(400, 'incomplete', 'Add your username and name before publishing.');
      await ensureProfile(db, user);
      try {
        return await db.transaction(async (tx) => {
          await tx
            .select({ id: profiles.id })
            .from(profiles)
            .where(eq(profiles.id, ownerId))
            .for('update');
          const [before] = await tx
            .select({ revision: pageDrafts.revision, data: pageDrafts.data })
            .from(pageDrafts)
            .where(eq(pageDrafts.ownerId, ownerId));
          if ((before?.revision ?? 0) !== revision) throw conflict();
          const valid = pageDraftFor(before?.data as PageDraft | undefined).safeParse(draft);
          if (!valid.success)
            throw new HttpError(
              400,
              'invalid',
              valid.error.issues[0]?.message ?? 'Check your page.',
            );
          await queueUnusedImages(app.deps, ownerId, before?.data, draft.links);
          const draftRow = { ownerId, data: draft, revision: revision + 1 };
          await tx
            .insert(pageDrafts)
            .values(draftRow)
            .onConflictDoUpdate({ target: pageDrafts.ownerId, set: draftRow });
          if (publish) {
            const { photo, work } = draft;
            const data: Published = {
              ...visibleProfile(draft),
              work: await selectWork(tx, ownerId, work),
            };
            const [previous] = await tx
              .select({ data: publicPages.data })
              .from(publicPages)
              .where(eq(publicPages.ownerId, ownerId));
            await queueUnusedImages(app.deps, ownerId, previous?.data, data.links);
            const row = {
              ownerId,
              handle: draft.handle,
              visible: true,
              revision: revision + 1,
              data,
              photo: photo ? Buffer.from(photo.split(',')[1] ?? '', 'base64') : null,
            };
            await tx
              .insert(publicPages)
              .values(row)
              .onConflictDoUpdate({ target: publicPages.ownerId, set: row });
          }
          return read(tx, ownerId);
        });
      } catch (error) {
        const e = error as { code?: string; cause?: { code?: string } };
        if ((e.cause?.code ?? e.code) === '23505')
          throw new HttpError(409, 'taken', 'That username is taken. Try another.');
        throw error;
      }
    },
  );
  app.delete(
    '/me/page/publication',
    { onRequest: app.authenticate, schema: { body: z.object({ revision: z.number().int() }) } },
    async (req) => {
      const owner = currentUser(req).id;
      return db.transaction(async (tx) => {
        await tx
          .select({ id: profiles.id })
          .from(profiles)
          .where(eq(profiles.id, owner))
          .for('update');
        const [updated] = await tx
          .update(pageDrafts)
          .set({ revision: req.body.revision + 1 })
          .where(and(eq(pageDrafts.ownerId, owner), eq(pageDrafts.revision, req.body.revision)))
          .returning({ id: pageDrafts.ownerId });
        if (!updated) throw conflict();
        const [previous] = await tx
          .select({ data: publicPages.data })
          .from(publicPages)
          .where(eq(publicPages.ownerId, owner));
        await queueUnusedImages(app.deps, owner, previous?.data);
        await tx
          .update(publicPages)
          .set({ visible: false, photo: null, data: {} })
          .where(eq(publicPages.ownerId, owner));
        return read(tx, owner);
      });
    },
  );

  // Profile HTML, metadata and photos are fetched by the web server. Keep
  // different profiles behind the same server IP from sharing one quota.
  const publicRead = {
    schema: { params: handleParams },
    config: {
      rateLimit: {
        max: 600,
        timeWindow: '1 minute',
        keyGenerator: (request: import('fastify').FastifyRequest) => {
          const { handle } = request.params as { handle: string };
          return `profile:${request.ip}:${handle}`;
        },
      },
    },
  };
  app.get('/pages/:handle', publicRead, async (req, reply): Promise<PublicPage> => {
    const page = await live(db, req.params.handle);
    const { work, ...profile } = page.data;
    const entries = await resolveWork(db, page, work);
    reply.header('Cache-Control', 'no-store');
    return {
      ...profile,
      thumbnails: await thumbnailUrls(app.deps, page.owner, profile.links),
      version: page.version,
      photo: page.photo ? `/@${profile.handle}/photo?v=${page.version}` : null,
      work: await Promise.all(
        entries.map(
          async ({ members, ...card }): Promise<WorkCard> => ({
            ...card,
            count: members.length,
            previewUrl: await image(members.find((b) => b.previewKey)?.previewKey ?? null),
          }),
        ),
      ),
    };
  });
  app.get('/pages/:handle/photo', publicRead, async (req, reply) => {
    const [row] = await db
      .select({ photo: publicPages.photo })
      .from(publicPages)
      .where(and(eq(publicPages.handle, req.params.handle), eq(publicPages.visible, true)));
    if (!row?.photo) throw missing();
    return reply
      .header('Cache-Control', 'no-store')
      .type('image/jpeg')
      .send(Buffer.from(row.photo));
  });
  app.get(
    '/pages/:handle/work/:id',
    { schema: { params: handleParams.extend({ id: Uuid }) } },
    async (req, reply) => {
      const { item } = await featured(db, req.params.handle, req.params.id);
      reply.header('Cache-Control', 'no-store');
      return item.members.map(({ id, title }) => ({ id, title }));
    },
  );
  app.get(
    '/pages/:handle/work/:id/:board',
    { schema: { params: handleParams.extend({ id: Uuid, board: Uuid }) } },
    async (req, reply) => {
      const { board } = req.params;
      const { item } = await featured(db, req.params.handle, req.params.id);
      if (!item.members.some((b) => b.id === board)) throw missing();
      const [state] = await db
        .select({ state: boardDocs.state })
        .from(boardDocs)
        .where(eq(boardDocs.boardId, board));
      const doc = new Y.Doc(),
        clean = new Y.Doc();
      reply.header('Cache-Control', 'no-store');
      try {
        if (state) Y.applyUpdate(doc, state.state);
        const { ids } = clean.transact(() => copyDrawing(doc, clean));
        const rows = ids.size
          ? await db
              .select()
              .from(boardFiles)
              .where(and(eq(boardFiles.boardId, board), inArray(boardFiles.fileId, [...ids])))
          : [];
        const elements = Array.from(
          clean.getMap<Record<string, unknown>>(DOC.elements).values(),
          (el) => ({ ...el, link: null, customData: undefined }),
        );
        return {
          elements,
          files: await Promise.all(
            rows.map(async (f) => ({ id: f.fileId, mimeType: f.mime, url: await image(f.key) })),
          ),
        };
      } finally {
        doc.destroy();
        clean.destroy();
      }
    },
  );
};
