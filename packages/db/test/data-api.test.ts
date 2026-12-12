import postgres from 'postgres';
import { afterAll, describe, expect, it } from 'vitest';
import { testDatabase } from '../src/testing';

/**
 * Supabase's Data API serves every table the browser's roles (anon, authenticated) can read, with
 * the public key every visitor has. Supabase grants those roles everything on new tables by
 * default, so this sets a fresh database up the same way, runs every migration, and checks that
 * no table is left open (0013_lock_data_api.sql).
 */
const pg = await testDatabase('data_api', async (sql) => {
  await sql.unsafe(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
    END $$;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated;
  `);
});

describe.skipIf(!pg)('the browser cannot reach the database', () => {
  const sql = pg ? postgres(pg.url, { max: 1, onnotice: () => {} }) : null;
  afterAll(async () => {
    await sql?.end();
    await pg?.drop();
  });

  it('every table has row-level security and no grants to the browser roles', async () => {
    if (!sql) return;
    const tables = await sql<{ name: string; rls: boolean; open: boolean }[]>`
      select c.relname as name, c.relrowsecurity as rls,
        has_table_privilege('anon', c.oid, 'select,insert,update,delete')
          or has_table_privilege('authenticated', c.oid, 'select,insert,update,delete') as open
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'`;
    expect(tables.length).toBeGreaterThan(5);
    expect(tables.filter((t) => !t.rls).map((t) => t.name)).toEqual([]);
    expect(tables.filter((t) => t.open).map((t) => t.name)).toEqual([]);
  });

  it('tables made later start closed too', async () => {
    if (!sql) return;
    await sql`create table public.later_test (id int)`;
    const [row] = await sql<{ open: boolean }[]>`
      select has_table_privilege('anon', 'public.later_test', 'select') as open`;
    expect(row?.open).toBe(false);
  });
});
