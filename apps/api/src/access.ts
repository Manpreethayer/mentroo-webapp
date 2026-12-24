import type { AuthUser } from '@mentroo/auth';
import {
  and,
  boardBooks,
  boards,
  type Db,
  eq,
  isNull,
  profiles,
  resolveBoardAccess,
  sessions,
} from '@mentroo/db';
import { type Board, type BoardRole, FEATURES } from '@mentroo/shared';
import { LIMITS, truncateText } from '@mentroo/shared/constants';
import type { FastifyRequest } from 'fastify';
import { HttpError } from './app';
import type { Invites } from './invite';

export function currentUser(req: FastifyRequest): AuthUser {
  if (!req.user) throw new HttpError(401, 'unauthorized', 'Sign in to continue.');
  return req.user;
}

const defaultName = (user: AuthUser) =>
  truncateText(user.email?.split('@')[0] ?? '', LIMITS.displayName) ||
  (user.isAnonymous ? 'Guest' : 'Host');

/** Every user gets a profile row on first contact; returns it. */
export async function ensureProfile(db: Db, user: AuthUser) {
  const [known] = await db.select().from(profiles).where(eq(profiles.id, user.id));
  if (known) return known;
  const [row] = await db
    .insert(profiles)
    .values({ id: user.id, displayName: defaultName(user) })
    .onConflictDoNothing()
    .returning();
  if (row) return row;
  const [existing] = await db.select().from(profiles).where(eq(profiles.id, user.id));
  if (!existing) throw new HttpError(500, 'internal', 'Profile missing.');
  return existing;
}

/** Applied to board lookups, including invites that predate a release change. */
export const enabledBoard = FEATURES.readingRooms ? undefined : eq(boards.kind, 'board');

export async function boardAccess(db: Db, boardId: string, userId: string) {
  return resolveBoardAccess(db, boardId, userId, FEATURES.readingRooms);
}

/** The board and the caller's role, or 404 (we don't reveal boards you can't open). */
export async function requireBoard(db: Db, boardId: string, userId: string, role?: BoardRole) {
  const access = await boardAccess(db, boardId, userId);
  if (!access || (role === 'owner' && access.role !== 'owner'))
    throw new HttpError(404, 'not_found', 'This board does not exist or you are not on it.');
  return access;
}

export async function activeSession(db: Db, boardId: string) {
  const [row] = await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.boardId, boardId), isNull(sessions.endedAt)));
  return row ?? null;
}

export function inviteUrl(
  webUrl: string,
  invites: Invites,
  board: { id: string; inviteVersion: number },
) {
  return `${webUrl.replace(/\/+$/, '')}/b/${board.id}#i=${invites.token(board.id, board.inviteVersion)}`;
}

export async function boardView(
  db: Db,
  deps: { invites: Invites; webUrl: string },
  board: typeof boards.$inferSelect,
  role: BoardRole,
  access?: { collection?: Board['collection']; canEdit?: boolean },
): Promise<Board> {
  const [owner] = await db
    .select({ name: profiles.displayName })
    .from(profiles)
    .where(eq(profiles.id, board.ownerId));
  const session = FEATURES.recordings ? await activeSession(db, board.id) : null;
  const [book] =
    board.kind === 'reading'
      ? await db
          .select({ id: boardBooks.bookId })
          .from(boardBooks)
          .where(eq(boardBooks.boardId, board.id))
          .limit(1)
      : [];
  return {
    id: board.id,
    title: board.title,
    role,
    saved: board.savedAt !== null,
    ownerName: owner?.name ?? 'Host',
    sharing: board.sharing,
    inviteUrl:
      role === 'owner' && (board.kind === 'reading' || board.sharing !== 'private')
        ? inviteUrl(deps.webUrl, deps.invites, board)
        : null,
    expiresAt: board.expiresAt?.toISOString() ?? null,
    collection: access?.collection,

    allowCloning: board.allowCloning,
    everyoneCanDraw: role === 'owner' ? board.everyoneCanDraw : access?.canEdit === true,
    activeSession: session
      ? {
          id: session.id,
          startedAt: session.startedAt.toISOString(),
          endsAt: session.endsAt?.toISOString() ?? null,
        }
      : null,
    kind: board.kind,
    bookId: book?.id ?? null,
  };
}
