import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';

const ADMIN =
  process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:55322/postgres';

/**
 * A fresh, migrated database for one test file, separate from the one you develop with. Null
 * when Postgres isn't running, so tests that need it can be skipped.
 */
export async function testDatabase(
  name: string,
  /** Runs on the new database before the migrations (e.g. to set it up like Supabase's). */
  before?: (sql: postgres.Sql) => Promise<unknown>,
  /** Optional upgrade fixtures inserted immediately before a particular migration. */
  beforeMigration?: (file: string, sql: postgres.Sql) => Promise<void>,
) {
  const url = new URL(ADMIN);
  // Tests create and drop databases: never anywhere but this machine (or CI's own service).
  if (!['127.0.0.1', 'localhost', 'postgres'].includes(url.hostname))
    throw new Error(`Refusing to run tests against ${url.hostname}`);
  const admin = postgres(ADMIN, { max: 1, connect_timeout: 3, onnotice: () => {} });
  const db = `mentroo_test_${name}`;
  try {
    // Migration 0001 expects Supabase's roles even on vanilla Postgres. Roles are
    // cluster-wide, so serialize setup on the shared admin DB across test workers.
    await admin.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtext('mentroo_test_roles'))`;
      await tx`
        DO $$ BEGIN
          IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
            CREATE ROLE anon NOLOGIN;
          END IF;
          IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
            CREATE ROLE authenticated NOLOGIN;
          END IF;
        END $$`;
    });
    await admin.unsafe(`drop database if exists ${db} with (force)`);
    await admin.unsafe(`create database ${db}`);
  } catch (err) {
    await admin.end({ timeout: 1 });
    if ((err as { code?: string }).code === 'ECONNREFUSED') return null;
    throw err;
  }
  url.pathname = `/${db}`;
  const sql = postgres(url.href, { max: 1, onnotice: () => {} });
  await before?.(sql);
  const dir = fileURLToPath(new URL('../migrations/', import.meta.url));
  for (const file of (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()) {
    await beforeMigration?.(file, sql);
    await sql.unsafe(await readFile(dir + file, 'utf8'));
  }
  await sql.end();
  return {
    url: url.href,
    drop: async () => {
      await admin.unsafe(`drop database if exists ${db} with (force)`);
      await admin.end();
    },
  };
}
