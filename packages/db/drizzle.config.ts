import { defineConfig } from 'drizzle-kit';

// Migrations need a *direct* or *session-mode* connection (not the transaction pooler).
const url =
  process.env.DATABASE_MIGRATION_URL ??
  process.env.DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:55322/postgres';

export default defineConfig({
  schema: './src/schema.ts',
  out: './migrations',
  dialect: 'postgresql',
  // Only manage our schema; `auth`, `storage` etc. belong to Supabase.
  schemaFilter: ['public'],
  dbCredentials: { url },
  migrations: { table: '__drizzle_migrations', schema: 'public' },
  strict: true,
  verbose: true,
});
