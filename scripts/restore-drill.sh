#!/usr/bin/env bash
# Backup restore drill: takes a backup of SOURCE, restores it into an empty TARGET database, and
# proves the copy is complete. Run it against a hosted project before launch and every quarter
# (docs/backup-and-recovery.md), and locally to try the procedure.
#
#   SOURCE_URL=postgresql://…  TARGET_URL=postgresql://…  scripts/restore-drill.sh
#
# SOURCE_URL  the database to back up (read only; use a session-mode or direct URL)
# TARGET_URL  an EMPTY database to restore into: the drill refuses one with tables in `public`
#
# It backs up Mentroo's own schema (`public`); sign-in data (`auth`) is restored by Supabase
# itself in a real recovery. Checks: every table's exact row count, the migration history, and
# fingerprints of the ids and documents that matter most. Prints the time each step took.
# Uses the Postgres 17 tools in Docker, so no local Postgres client is needed.
set -euo pipefail

: "${SOURCE_URL:?Set SOURCE_URL}"
: "${TARGET_URL:?Set TARGET_URL}"
IMAGE=postgres:17-alpine
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

pg() { docker run --rm -i -v "$work:/work" "$IMAGE" "$@"; }
q() { pg psql "$1" -XAtq -v ON_ERROR_STOP=1 -c "$2"; }
now() { date +%s; }

echo "== target must be empty"
existing=$(q "$TARGET_URL" "select count(*) from pg_tables where schemaname = 'public'")
if [ "$existing" != "0" ]; then
  echo "TARGET_URL has $existing tables in public: refusing to restore over them." >&2
  exit 1
fi

echo "== backup"
t0=$(now)
pg pg_dump --format=custom --no-owner --no-privileges --schema=public --file=/work/backup.dump "$SOURCE_URL"
t1=$(now)
size=$(du -h "$work/backup.dump" | cut -f1)
echo "backup: $size in $((t1 - t0)) s"

echo "== restore"
pg pg_restore --no-owner --no-privileges --clean --if-exists --exit-on-error --dbname="$TARGET_URL" /work/backup.dump
t2=$(now)
echo "restore: $((t2 - t1)) s"

echo "== verify"
tables=$(q "$SOURCE_URL" "select tablename from pg_tables where schemaname = 'public' order by 1")
fail=0
for t in $tables; do
  a=$(q "$SOURCE_URL" "select count(*) from public.\"$t\"")
  b=$(q "$TARGET_URL" "select count(*) from public.\"$t\"")
  if [ "$a" = "$b" ]; then echo "  ok  $t: $a rows"; else echo "  BAD $t: $a in source, $b restored"; fail=1; fi
done

fingerprint() {
  q "$1" "select md5(coalesce(string_agg(x, ',' order by x), '')) from (
    select 'b:' || id::text || ':' || title as x from public.boards
    union all select 'k:' || id::text || ':' || name from public.books
    union all select 'd:' || board_id::text || ':' || md5(state) from public.board_docs
    union all select 'n:' || book_id::text || ':' || user_id::text || ':' || md5(state) from public.book_notebooks
    union all select 'm:' || hash from public.__drizzle_migrations
  ) s"
}
fa=$(fingerprint "$SOURCE_URL")
fb=$(fingerprint "$TARGET_URL")
if [ "$fa" = "$fb" ]; then
  echo "  ok  fingerprint of boards, books, board documents, notebooks and migrations: $fa"
else
  echo "  BAD fingerprint differs: $fa (source) vs $fb (restored)"
  fail=1
fi
t3=$(now)

echo "== result"
echo "backup $((t1 - t0)) s, restore $((t2 - t1)) s, verify $((t3 - t2)) s, total $((t3 - t0)) s"
if [ "$fail" = "1" ]; then
  echo "RESTORE DRILL FAILED" >&2
  exit 1
fi
echo "RESTORE DRILL PASSED"
