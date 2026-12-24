import { and, eq, isNull, or, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';
import { boardBooks, boardMembers, boards, books } from './schema';

// Query helpers re-exported so apps never depend on drizzle-orm directly: one instance, one
// set of types across the monorepo.
export {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  or,
  sql,
} from 'drizzle-orm';
export * from './schema';
export { schema };

// Load balancers time out after five seconds. Share a pending check so a
// stalled connection cannot fill the database pool with health requests.
export function createReadinessCheck(check: () => Promise<unknown>, timeoutMs = 2000) {
  let pending: Promise<boolean> | undefined;
  return async () => {
    pending ??= Promise.resolve()
      .then(check)
      .then(
        () => true,
        () => false,
      )
      .finally(() => {
        pending = undefined;
      });
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        pending,
        new Promise<boolean>((resolve) => {
          timer = setTimeout(() => resolve(false), timeoutMs);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  };
}

export interface DbOptions {
  /** Max connections per process. Keep small: the pooler (Supavisor/RDS Proxy) multiplexes. */
  max?: number;
}

/**
 * Creates a Drizzle client. Use the *transaction pooler* URL (port 6543 on Supabase) for app
 * traffic; prepared statements are disabled because transaction pooling does not support them.
 */
export function createDb(url: string, opts: DbOptions = {}) {
  const client = postgres(url, {
    max: opts.max ?? 10,
    prepare: false,
    idle_timeout: 20,
    connect_timeout: 10,
  });
  const db = drizzle(client, { schema });
  return {
    db,
    /** Cheap connectivity check for readiness probes. */
    ping: async () => {
      await client`select 1`;
    },
    close: () => client.end({ timeout: 5 }),
  };
}

export type Db = ReturnType<typeof createDb>['db'];

/**
 * Who may read a book (a condition on `books`): its owner, and everyone in its reading room,
 * while the room exists. The API and the collab server both ask this.
 */
export function bookReadableBy(userId: string) {
  return or(
    eq(books.ownerId, userId),
    sql`exists (
      select 1 from ${boardBooks}
      join ${boardMembers} on ${boardMembers.boardId} = ${boardBooks.boardId}
      join ${boards} on ${boards.id} = ${boardBooks.boardId}
      where ${boardBooks.bookId} = ${books.id}
        and ${boardMembers.userId} = ${userId}
        and ${boards.kind} = 'reading'
        and ${boards.archivedAt} is null
    )`,
  );
}

/** One access decision for HTTP and live drawing. A board invite grants independent access. */
export async function resolveBoardAccess(
  db: Pick<Db, 'select'>,
  boardId: string,
  userId: string,
  readingRooms: boolean,
) {
  const { collections, collectionMembers } = schema;
  const [row] = await db
    .select({
      board: boards,
      direct: boardMembers.role,
      boardPermission: sql<
        string | null
      >`(select permission from invitations where id=board_members.invitation_id)`,
      folderPermission: sql<
        string | null
      >`(select permission from invitations where id=collection_members.invitation_id)`,
      named: sql<boolean>`exists(select 1 from invitations where collection_id=collections.id)`,
      title: collections.title,
      sharing: collections.sharing,
      joined: collectionMembers.userId,
    })
    .from(boards)
    .leftJoin(
      boardMembers,
      and(eq(boardMembers.boardId, boards.id), eq(boardMembers.userId, userId)),
    )
    .leftJoin(
      collections,
      and(eq(collections.id, boards.collectionId), eq(collections.ownerId, boards.ownerId)),
    )
    .leftJoin(
      collectionMembers,
      and(eq(collectionMembers.collectionId, collections.id), eq(collectionMembers.userId, userId)),
    )
    .where(
      and(
        eq(boards.id, boardId),
        isNull(boards.archivedAt),
        readingRooms ? undefined : eq(boards.kind, 'board'),
      ),
    );
  if (!row) return null;
  const direct =
    row.direct === 'owner' ||
    (row.direct === 'participant' &&
      (row.board.kind === 'reading' || !!row.boardPermission || row.board.sharing !== 'private'));
  const inherited = !!row.joined && (row.folderPermission !== null || row.sharing !== 'private');
  if (!direct && !inherited) return null;
  // The legacy drawing switch still limits pre-migration links and reading rooms.
  // An explicit Editor invitation is independent of that link setting.
  const linkEdit =
    (direct &&
      !row.boardPermission &&
      (row.board.kind === 'reading' || row.board.sharing === 'editor')) ||
    (inherited && !row.folderPermission && row.sharing === 'editor');
  const canEdit =
    row.direct === 'owner' ||
    row.boardPermission === 'editor' ||
    row.folderPermission === 'editor' ||
    (linkEdit && row.board.everyoneCanDraw);
  return {
    board: row.board,
    role: row.direct ?? ('participant' as const),
    direct,
    canEdit,
    collection:
      (row.direct === 'owner' || inherited) && row.board.collectionId && row.title
        ? {
            id: row.board.collectionId,
            title: row.title,
            shared: row.sharing !== 'private' || row.named,
          }
        : null,
  };
}
