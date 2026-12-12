# Backups and disaster recovery

What can be lost, how it's backed up, how to restore it, and how fast. **Status (11 December
2026): the procedure is written and drilled locally; it has not yet been drilled against a hosted
Supabase project, because none exists yet.** Backup readiness for launch needs the hosted drill
in section 5.

## 1. What holds data

| Store                        | Holds                                                                                                                           | Backed up by                                          | Loss if it vanished without a backup     |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ---------------------------------------- |
| Supabase Postgres (`public`) | Accounts' boards, board documents, PDFs' records, notebooks (notes, highlights, flashcards), recordings' timelines, memberships | Supabase backups (section 2)                          | Everything people made in their accounts |
| Supabase Auth (`auth`)       | Sign-in identities (emails)                                                                                                     | The same Supabase backups                             | People couldn't sign in to their data    |
| S3 `documents`               | PDF files                                                                                                                       | S3's own durability (11 nines); no versioning (see 4) | PDFs (their records would remain)        |
| S3 `board-files`             | Images on boards, covers                                                                                                        | Same                                                  | Images on boards                         |
| S3 `recordings`              | Recording audio                                                                                                                 | Same                                                  | Recordings' sound                        |
| ElastiCache (Valkey)         | Locks, signals, rate limits, live sync between collab servers                                                                   | Daily snapshots (3 kept)                              | Nothing lasting: it rebuilds itself      |
| People's browsers            | Boards and PDFs kept on a device (no account)                                                                                   | The person's own "Back up this device" file           | Only on that device, by design           |

## 2. Supabase backup settings (to turn on before launch)

Set these in the Supabase dashboard for the **prod** project:

1. **Plan: Pro** (Free projects have no backups). Pro includes **daily backups, kept 7 days**.
2. **Point-in-time recovery (PITR) add-on**: restores to any second in its retention window (7,
   14 or 28 days; 7 is enough to start). This is what makes the RPO minutes instead of a day.
3. **Settings → Database → Backups**: confirm both show, and note the oldest restorable point.
4. Confirm each item in the dashboard as you set it; plans and add-ons change, so check Supabase's
   current documentation rather than relying on this page for exact limits.

Dev and qa can stay on the Free plan without backups: they hold test data only.

## 3. Recovery objectives

|                             | Target                                                    | How it's met                                                                                                  |
| --------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| **RPO** (data you can lose) | ≤ 5 minutes with PITR; ≤ 24 hours with daily backups only | PITR replays the database's change log to the second you choose                                               |
| **RTO** (time to be back)   | ≤ 2 hours                                                 | Restore (minutes to an hour, by size), point the API and collab at it (a Terraform apply and a deploy), check |

The RTO is an estimate until the hosted drill measures it; record the drill's real times in the
table at the end of this page.

## 4. Files in S3: a decision for you

The buckets have **no versioning**, on purpose: deleting a board, a PDF or an account must really
erase it (the privacy policy says so). The cost: a bug or a mistaken bulk delete can't be undone
for files. S3 itself doesn't lose objects (11 nines of durability), and production buckets can't
be deleted by Terraform while they hold files (`deletion_protection`).

If you'd rather be able to undo deletions for a short time, turn on versioning with old versions
expiring after **7 days**, and change the privacy policy's "erased within minutes" to "within 7
days". That's a product and legal choice, so it's not done here.

## 5. The restore drill

`scripts/restore-drill.sh` takes a backup of a database, restores it into an empty one, and
proves the copy is complete: the exact row count of every table, plus a fingerprint of every
board, PDF record, board document, notebook and migration. It refuses to restore over a database
that has tables.

### Local drill: done, 11 December 2026

Against the local stack (Postgres 17), restoring into a new database `mentroo_restore_drill`:

```
ok  __drizzle_migrations: 14 rows      ok  board_books: 1 rows      ok  board_docs: 18 rows
ok  board_files: 3 rows                ok  board_members: 89 rows   ok  boards: 62 rows
ok  book_notebooks: 11 rows            ok  books: 10 rows           ok  profiles: 59 rows
ok  session_audio: 17 rows             ok  session_updates: 5143 rows   ok  sessions: 41 rows
ok  fingerprint … e8f749b3a8796ddba709eee271939ca3
backup 1 s, restore 1 s, verify 12 s, total 14 s
RESTORE DRILL PASSED
```

Then the application itself was pointed at the restored copy: a second API on port 4190 with
`DATABASE_URL` set to the restored database answered `/readyz`, and listed the same 24 boards for
the busiest account as the live API (identical fingerprint of ids and titles).

### Hosted drill: to do before launch (about 1 hour)

Do this once before launch, then every quarter, and after any change to how data is stored.

1. **Make a restore target.** Supabase dashboard → the prod project → **Database → Backups →
   Restore to a new project** (from a daily backup, or from PITR at a chosen time). Name it
   `mentroo-restore-drill`. Note the time you started.
2. **Check the restore against prod** at the restored point. From a machine with Docker:

   ```bash
   SOURCE_URL='<prod direct connection URL>' TARGET_URL='<an empty database you created>' scripts/restore-drill.sh
   ```

   This checks that taking and restoring a fresh logical backup works. For the dashboard restore,
   compare the restored project's row counts with prod's as of the restore point (expect prod to
   have a little more: activity since then).
3. **Prove the app works on it:** point the **qa** API and collab at the restored project
   (`DATABASE_URL` in qa's app secret, then redeploy qa), sign in as a test account that exists in
   prod data, open a board and a PDF, and check notes and bookmarks are there. Point qa back
   afterwards.
4. **Record** the start and finish times (that's your measured RTO), the restore point (your RPO
   in practice), and any problem, in the table below.
5. **Delete** the `mentroo-restore-drill` project: it holds a copy of real people's data.

Never copy production data to a laptop or into dev; the drill stays inside Supabase and QA.

## 6. Real recovery, step by step

1. **Stop writes**: scale the `api` and `collab` ECS services to 0 (AWS console → ECS → the
   cluster → each service → Update → desired tasks 0), so nothing writes to a database you're
   about to replace.
2. **Restore**: Supabase → Backups → PITR to just before the incident (or the last good daily
   backup), into the same project (in place) or a new one.
3. If it went to a new project, update `DATABASE_URL` and `DATABASE_MIGRATION_URL` in the HCP
   workspace (they come from the Supabase module), apply Terraform, then redeploy.
4. **Start**: scale `api` and `collab` back up (Terraform's minimums apply on the next apply, or
   set them in the console).
5. **Check**: the deploy's smoke test, a sign-in, a board, a PDF, and the Data API check
   (`node scripts/check-data-api.mjs`).
6. **Tell people** what happened and what (if anything) was lost.

## 7. Drill log

| Date        | Where                           | Restore point | Measured RTO    | Result       | Notes                                                 |
| ----------- | ------------------------------- | ------------- | --------------- | ------------ | ----------------------------------------------------- |
| 11 Dec 2026 | Local stack                     | Live          | 14 s for 244 KB | Passed       | Procedure check only; not evidence for hosted backups |
|             | Hosted (prod → restore project) |               |                 | **Not done** | Required before launch                                |
