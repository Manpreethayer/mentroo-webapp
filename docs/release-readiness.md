# Mentroo release readiness

For the current whiteboard and Collections release, follow the [V1 launch review](v1-launch-review.md).
The call-specific checks below apply when calls are enabled.

Date: 11 December 2026. This follows [engineering-audit.md](engineering-audit.md) and records
what has been done since, with evidence, and what still stands between Mentroo and a public
launch.

**Verdict: not ready for public launch.** Every P0 that can be finished in code is done and
tested. The remaining P0s need things a code change can't provide: a hosted environment, real
devices, a restore of a real backup, and a lawyer. Each has an exact procedure ready.

## 1. P0 status

| P0                                     | Software done                                                                                                                                     | Evidence                                                             | Still needed (outside the code)                                                       |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| **Security: Data API lockdown**        | ✅ Migration `0013`; automated checks at three levels                                                                                             | See section 3                                                        | Apply to each hosted environment (the deploy does it) and see the deploy's check pass |
| **Error tracking**                     | ✅ Sentry in web (browser and server), api, collab; scrubbing; noise filters; release and environment tags; source maps uploaded and then deleted | Tests and a full browser-to-Sentry check (section 4)                 | Create the Sentry projects and alerts, set the DSNs, then trigger a test error in QA  |
| **Backups and recovery**               | ✅ Runbook, drill script, local restore drill                                                                                                     | Local drill passed, and the app ran on the restored copy (section 5) | Supabase Pro + PITR on prod; **a hosted restore drill**                               |
| **Calls on real devices and networks** | ✅ Test plan; automated fake-device call test                                                                                                     | Automated call test passed (section 6)                               | **Run the manual matrix** (8 devices × 8 scenarios, 6 networks, 3 group sizes)        |
| **Legal** (from the audit)             | ✅ Draft pages                                                                                                                                    | —                                                                    | Lawyer's review, then `draft: false`                                                  |

## 2. P1 status

| P1                                  | Status                 | Evidence                                                                                                                                                                                                                                                                                                                                                                                                         |
| ----------------------------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Camera and microphone selection** | ✅ Done                | A "Microphone and camera" menu in the call bar. It switches without renegotiating (the track is replaced on the sender), remembers your choice, falls back to the default if a device is gone, joins with microphone only if the camera is unavailable or busy, recovers on its own when a device is unplugged, and turns the old camera off first on phones. The automated call test switches devices mid-call. |
| **Browser end-to-end tests**        | ✅ Done                | 12 Playwright tests: sign-in, permissions, live collaboration, persistence, offline catch-up, view-only, strangers kept out, PDFs with and without an account, bookmarks, calls, phone layouts. All pass locally. A nightly GitHub workflow is ready but **not yet run on GitHub** (no remote yet).                                                                                                              |
| **AWS load testing**                | 🟡 Tool ready, not run | `load:hosted` targets a deployed environment with real accounts and cleans up after itself; proven against the local stack. **The QA run (steps A–F in [load-testing.md](load-testing.md)) needs QA to exist.**                                                                                                                                                                                                  |

## 3. Security verification

| Check                                                                 | Result                                                                                                                                                                                                                                                                                                                                                              |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Migration `0013` reviewed                                             | Revokes all privileges of `anon` and `authenticated` in `public` (tables, sequences, functions), closes future objects by default, and turns on RLS (no policies) where it was missing. No data change; safe to run again. It touches only the browser roles: the API and collab connect as the table owner, and Supabase's own `auth` and `storage` are untouched. |
| Database regression test (`packages/db/test/data-api.test.ts`)        | **Pass**. It recreates Supabase's open-by-default grants, runs every migration, and checks no table is open; confirmed **failing without 0013** (it lists `board_books`, `book_notebooks`, `books`).                                                                                                                                                                |
| Hosted-style check (`scripts/check-data-api.mjs`)                     | **Pass** against local Supabase: 15 tables over REST, plus the REST table list and GraphQL. Confirmed it **catches an exposure** (re-opened `books` → exit 1, "REST serves books"). It now runs in every deploy, right after the migrations, and stops the deploy on failure.                                                                                       |
| API access-control test (every board, recording, file and call route) | **Pass**. An outsider gets 404 on all 17; a participant is refused all 5 host-only actions; a reset invite shuts out its old copies; nothing changes the board.                                                                                                                                                                                                     |
| Collab access-control test                                            | **Pass**. A stranger is refused the board; a view-only participant's edits never reach the host on the other server; nobody opens another person's notebook.                                                                                                                                                                                                        |
| End-to-end: a stranger in a real browser                              | **Pass**. "This board isn't available", API 404.                                                                                                                                                                                                                                                                                                                    |
| Server secrets in the browser bundle                                  | **None found.** The production build was scanned for the service-role key, secret key and JWT secret (values compared, never printed) and server setting names: 0 files. The web app reads only `NEXT_PUBLIC_*` settings.                                                                                                                                           |
| Storage, functions                                                    | No public functions; all buckets private; no storage policies (locally). Hosted files are in S3, readable only through the tasks' IAM role and signed URLs.                                                                                                                                                                                                         |
| **Hosted environment after migration**                                | **Not done**: no hosted environment yet. The deploy's check verifies it automatically on the first deploy.                                                                                                                                                                                                                                                          |

## 4. Error tracking evidence

- `apps/api/test/sentry.test.ts`: the real SDK sends to a fake Sentry endpoint. The report carries
  the error, `service: api` and the release; no invite token, bearer token, cookie, request body
  or email. **Pass.**
- `packages/shared/test/scrub.test.ts`: URLs lose their query and hash (invite tokens, storage
  signatures), users keep only their id. **Pass.**
- Browser, end to end: a production build pointed at a fake Sentry endpoint. An error thrown in
  the page went through the same-origin tunnel and the web server to Sentry with `service: web`,
  `environment: staging-check`, `release: localcheck`. The page URL had `?q=secret-query#i=invite-secret`;
  **0 occurrences** of either reached Sentry. The production build ships **0 public source maps**.
- With several collab servers, the expected "couldn't take the save lock" messages are no longer
  printed (191 in 45 s before the fix, 0 after).
- **Not done:** reports reaching a real Sentry project from QA, and alerts firing. Setup and the
  check are in `mentroo-infra/docs/setup.md` → "Error reports".

## 5. Backup evidence

- **Local drill, 11 December 2026** (`scripts/restore-drill.sh`, Postgres 17): all 12 tables'
  row counts matched; the fingerprint of boards, PDF records, board documents, notebooks and
  migrations matched (`e8f749b3…`). Backup 1 s, restore 1 s, verify 12 s.
- The **app ran on the restored copy**: a second API on it listed the same 24 boards for the
  busiest account as the live API (identical fingerprint).
- **Not done:** the hosted drill, which is the one that counts for launch. Procedure, RPO
  (≤ 5 minutes with PITR) and RTO (≤ 2 hours, to be measured) are in
  [backup-and-recovery.md](backup-and-recovery.md).
- **Decision for you:** whether S3 should keep deleted files for 7 days (versioning), which
  means changing the privacy policy's wording. Section 4 of that page.

## 6. Call testing

| Covered                                                                           | Result                                                       |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Two people through the real Cloudflare SFU, fake camera and microphone (Chromium) | **Pass**                                                     |
| Switching device mid-call; leaving                                                | **Pass**                                                     |
| iOS Safari, Android Chrome, desktop Safari, Firefox, Edge                         | **Not run** (manual: [call-test-plan.md](call-test-plan.md)) |
| Strict firewall (TURN over TLS), network switch, poor network                     | **Not run** (manual)                                         |
| Permission denied, device unplugged, phone backgrounding                          | Code paths built; **not run on real devices**                |
| Screen sharing                                                                    | Not a feature yet (P2)                                       |

## 7. Automated test results (11 December 2026)

| Suite                                                                          | Result   |
| ------------------------------------------------------------------------------ | -------- |
| Lint (260 files)                                                               | Pass     |
| Typecheck, 6 packages                                                          | Pass     |
| Unit and integration: shared 2, db 2, web 19, api 16, collab 16 = **55 tests** | All pass |
| End-to-end, desktop: 10 tests                                                  | All pass |
| End-to-end, phone size: 2 tests                                                | All pass |
| Production build, 0 public source maps                                         | Pass     |
| Terraform validate, module tests (mocked full plan)                            | Pass     |
| Workflow lint (actionlint), both repos                                         | Pass     |

## 8. Known limitations

- **Delivery across collab servers:** splitting one board's people across collab servers slows
  delivery (p95 151 ms vs 6 ms on one server, on a laptop). A routing fix is P2.
- **Board saves** write the whole document; fine at measured sizes (about 130 KB), P3 to make
  incremental.
- **Recording** is the largest database write cost; compacting finished recordings is P2.
- **Device choice** happens in the call, not before joining (no pre-join preview); no speaker
  choice.
- **SVG uploads** are allowed (low risk); P2.

## 9. Deploy and roll back

**First deploy of an environment:** follow `mentroo-infra/docs/setup.md` (Parts 1–3). The deploy:

1. copies the already-built images into ECR;
2. runs migrations (including `0013`);
3. **checks the Data API exposes no tables**, and stops if it does;
4. rolls out ECS (rolling, with automatic rollback if new tasks never become healthy);
5. deploys the web app;
6. checks every service reports the new commit.

**Rolling back the app:** Actions → **Release to production** → paste the previous good commit's
full SHA → Run. Its images are already in ECR (tags are immutable), so it's a redeploy, not a
rebuild. ECS also rolls back by itself if a deploy never becomes healthy.

**Migrations** are written to be backwards compatible (expand, deploy, contract), so the previous
release still works on a migrated database. `0013` only removes the browser roles' access; there's
no reason to roll it back, and nothing in the app depends on that access.

**Rolling back infrastructure:** revert the Terraform commit, apply (prod by hand). Databases and
buckets are protected from deletion (`prevent_destroy`, `deletion_protection`).

## 10. To launch, in order

1. Push both repos; set up dev, then qa (`mentroo-infra/docs/setup.md`), with Sentry DSNs.
2. First QA deploy: confirm the Data API check passed in the deploy log, and the Sentry test error arrived.
3. Run the call matrix in QA ([call-test-plan.md](call-test-plan.md)); fix what it finds.
4. Run the QA load test, steps A–F ([load-testing.md](load-testing.md)); record the first bottleneck.
5. Prod on Supabase Pro + PITR; run the hosted restore drill ([backup-and-recovery.md](backup-and-recovery.md)).
6. Legal review; set `draft: false`.
7. Release to production; a week of beta with monitoring before opening it to everyone.
