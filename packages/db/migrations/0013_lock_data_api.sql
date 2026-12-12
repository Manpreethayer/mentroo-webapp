-- Close Supabase's auto-generated Data API (PostgREST / GraphQL) to the browser's keys, for
-- every table, including ones added later.
--
-- The browser holds the public (anon) key and, after sign-in, a user token ("authenticated").
-- Mentroo never reads the database with them: every read and write goes through the API and the
-- collab server, which connect as the table owner. 0001 locked the tables that existed then, but
-- Supabase grants both roles full access to every table created later in `public`: `books`,
-- `book_notebooks` (people's private highlights, notes and flashcards) and `board_books` were
-- readable and writable with the public key.
--
-- After this, the public key can only be used for sign-in (Supabase Auth). Server roles
-- (postgres, service_role) are unchanged. If a feature ever needs the browser to read a table
-- directly, grant just that table to `authenticated` and add a row-level security policy for it.

DO $$
BEGIN
  -- Only Supabase has these roles (a plain Postgres, as in CI, has nothing to lock).
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
    REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon, authenticated;

    -- Tables, sequences and functions created by future migrations start closed too.
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated;
  END IF;
END
$$;
--> statement-breakpoint

-- A second lock on every table that was missing it: row-level security with no policies denies
-- everything to the browser's roles, even if a grant comes back by mistake.
ALTER TABLE "books" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "book_notebooks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "board_books" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE IF EXISTS "__drizzle_migrations" ENABLE ROW LEVEL SECURITY;
