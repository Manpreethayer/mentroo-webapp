import { eq, or, sql } from 'drizzle-orm';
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
