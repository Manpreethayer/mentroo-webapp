import type { AuthUser } from '@mentroo/auth';
import {
  and,
  boardMembers,
  collectionMembers,
  type Db,
  desc,
  eq,
  invitations,
  isNull,
  or,
  profiles,
  sql,
} from '@mentroo/db';
import { type MemberQuery, PEOPLE_CHANNEL, type PeopleSignal } from '@mentroo/shared';
import { ensureProfile } from './access';
import type { AppDeps } from './app';
import { decodeCursor, encodeCursor, toPage } from './pages';

type Scope = { boardId: string; collectionId?: string } | { collectionId: string };

export async function memberPage(db: Db, scope: Scope, { q, cursor, limit = 24 }: MemberQuery) {
  const after = decodeCursor(cursor);
  const filter = q?.replace(/[\\%_]/g, (c) => `\\${c}`);
  const rows = await db
    .select({
      id: invitations.id,
      email: invitations.email,
      permission: invitations.permission,
      name: profiles.displayName,
      userId: invitations.userId,
      boardId: invitations.boardId,
      sort: sql<string>`invitations.created_at::text`,
    })
    .from(invitations)
    .leftJoin(profiles, eq(invitations.userId, profiles.id))
    .where(
      and(
        or(
          'boardId' in scope ? eq(invitations.boardId, scope.boardId) : undefined,
          scope.collectionId ? eq(invitations.collectionId, scope.collectionId) : undefined,
        ),
        filter
          ? sql`(profiles.display_name ilike ${`%${filter}%`} or invitations.email ilike ${`%${filter}%`})`
          : undefined,
        after
          ? sql`(invitations.created_at,invitations.id)<(${after[0]}::timestamptz,${after[1]}::uuid)`
          : undefined,
      ),
    )
    .orderBy(desc(invitations.createdAt), desc(invitations.id))
    .limit(limit + 1);
  const page = toPage(rows, limit, (r) => encodeCursor(r.sort, r.id));
  return {
    nextCursor: page.nextCursor,
    items: page.items.map(({ sort, name, userId, boardId, ...r }) => ({
      ...r,
      name: name ?? r.email,
      pending: !userId,
      joinedAt: new Date(sort).toISOString(),
      viaBoard: !!boardId,
      viaCollection: !boardId,
    })),
  };
}

export function refreshAccess({ redis }: AppDeps, grant: typeof invitations.$inferSelect) {
  if (!grant.userId) return;
  const signal: PeopleSignal = grant.boardId
    ? { action: 'board-access', boardId: grant.boardId, userId: grant.userId }
    : { action: 'collection', collectionId: grant.collectionId as string, userId: grant.userId };
  return redis.publish(PEOPLE_CHANNEL, JSON.stringify(signal));
}

// Only the authenticated account's verified email can claim a grant. The email URL
// contains no bearer token. Link-only sessions can be upgraded in place.
export async function claimInvitations(deps: AppDeps, user: AuthUser) {
  if (user.isAnonymous || !user.email) return;
  const { db } = deps;
  const pending = and(
    eq(invitations.email, user.email.trim().toLowerCase()),
    isNull(invitations.userId),
  );
  const [found] = await db.select({ id: invitations.id }).from(invitations).where(pending).limit(1);
  if (!found) return;
  await ensureProfile(db, user);
  const grants = await db.transaction(async (tx) => {
    const rows = await tx.update(invitations).set({ userId: user.id }).where(pending).returning();
    for (const row of rows) {
      if (row.boardId) {
        await tx
          .insert(boardMembers)
          .values({
            boardId: row.boardId,
            userId: user.id,
            role: 'participant',
            invitationId: row.id,
          })
          .onConflictDoUpdate({
            target: [boardMembers.boardId, boardMembers.userId],
            set: { invitationId: row.id },
            setWhere: eq(boardMembers.role, 'participant'),
          });
      } else if (row.collectionId) {
        await tx
          .insert(collectionMembers)
          .values({ collectionId: row.collectionId, userId: user.id, invitationId: row.id })
          .onConflictDoUpdate({
            target: [collectionMembers.collectionId, collectionMembers.userId],
            set: { invitationId: row.id },
          });
      }
    }
    return rows;
  });
  await Promise.all(grants.map((grant) => refreshAccess(deps, grant)));
}
