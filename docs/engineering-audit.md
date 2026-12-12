# Mentroo engineering audit and release readiness

Date: 11 December 2026. Scope: the whole monorepo (`apps/web`, `apps/api`, `apps/collab`,
`packages/*`) and the infrastructure repo (`mentroo-infra`).

This report separates three things on purpose: **what was fixed and tested**, **what was measured**,
and **what is recommended but not done or not verified**. Nothing here claims more than the
evidence shows.

> **Update, 11 December 2026 (second pass):** progress on every P0 and P1, with evidence, is in
> [release-readiness.md](release-readiness.md). Software for all P0s is done; the remaining P0s
> need a hosted environment, real devices, a hosted restore drill and a legal review.

**Verdict: not ready for a public launch yet.** The code is in good shape, and the one critical
security hole found has been fixed and tested. But four release blockers remain (section 14), all
of them outside what can be proven on one laptop: calls on real devices and networks, a staging
deployment with monitoring, backups, and a legal review.

---

## 1. Architecture assessment

```
Browser (Next.js 16, Excalidraw, Yjs, PDF.js, WebRTC)
  │ HTTPS (REST)          │ WSS (Yjs + awareness)       │ media (SRTP)
  ▼                       ▼                             ▼
apps/api  (Fastify)    apps/collab (Hocuspocus)     Cloudflare Realtime SFU + TURN
  ├── Supabase Postgres + Auth (email codes, guests)    ▲
  ├── Valkey/Redis (locks, signals, rate limits, collab sync)
  └── S3 (board images, recording audio, PDFs: browsers upload with signed URLs)
```

The architecture fits the product and doesn't need a rewrite:

- **Realtime sync is a CRDT (Yjs)**, which is the right choice here. Each board element is one map
  entry, resolved by Excalidraw's own version rule, so concurrent edits converge without a server
  deciding. No operational transformation or extra conflict layer is needed.
- **Live drawing never touches the database per stroke.** Strokes, cursors, the laser and Follow
  stay in memory and go straight to the other people on the board.
- **Media never passes through Mentroo's servers.** The API only brokers SFU sessions and checks
  who may pull which tracks.
- **The API and collab servers keep no state between requests** beyond in-memory documents, which
  Redis shares between collab servers. Both scale out behind the load balancer.
- **Persistence is debounced and batched.** Boards are saved at most every 2 s and at least every
  10 s while edited. Recordings go in one multi-row insert per second per server.
- **Offline first.** Boards and notebooks are cached in IndexedDB. Device-only boards and PDFs work
  with no account and no network.

Weak points (details in sections 5 and 13):

1. Each save rewrites the board's whole document. That's fine at today's sizes (about 130 KB after
   heavy drawing) but grows with the board.
2. Recordings add one row per 100 ms per board, which is the largest source of database writes.
3. With several collab servers, one board's people are spread across them at random. Every server
   then handles every change for that board, and delivery slows (measured below).

## 2. Feature inventory

| Area       | Present                                                                                                                                                                                                                                   | Missing or partial                                    |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Whiteboard | Excalidraw tools, freehand, shapes, text, images, embeds, frames; live cursors, laser, Follow, Present; view-only enforced by the server; undo/redo local to each person; offline boards                                                  | —                                                     |
| PDFs       | Library, upload up to 500 MB (signed PUT, type checked by the server), range loading, virtualised pages, search, contents, shared highlights and bookmarks (reading rooms), private notes and flashcards with spaced review, offline PDFs | Shared notes (by design notes are private)            |
| Calls      | Cloudflare SFU, TURN fallback, up to 6 cameras on screen, mute one or all, host removes people, automatic reconnect, recording of audio                                                                                                   | **No camera or microphone picker, no screen sharing** |
| Accounts   | Email code sign-in, guests by link, device mode, moving device items to an account, account deletion                                                                                                                                      | —                                                     |
| Ops        | Health and readiness endpoints, graceful shutdown, Terraform for dev/qa/prod, CI/CD                                                                                                                                                       | **No error tracking, no metrics dashboards**          |

## 3. Critical issues discovered

| #   | Issue                                                                                                                                                                                                                                                                                                                                                                                                                                        | Severity | Status                                              |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | --------------------------------------------------- |
| C1  | **Private data readable and writable with the public key.** Supabase's Data API exposed `books`, `book_notebooks` (people's private highlights, notes and flashcards) and `board_books` to anyone holding the anon key, which every visitor's browser receives. Tables created after the first lockdown migration inherited Supabase's open default grants. Confirmed by querying `/rest/v1/books` with the anon key: it returned real rows. | P0       | **Fixed and tested**                                |
| C2  | **Log flood with more than one collab server.** Every save skipped because another server holds the board's Redis lock printed a full error stack: 191 in 45 s at 50 boards. Expected behaviour, but it buries real errors and costs log storage.                                                                                                                                                                                            | P1       | **Fixed and tested**                                |
| C3  | **Slower delivery when a board's people are on different collab servers**: p95 151 ms against 6 ms on one server (section 13).                                                                                                                                                                                                                                                                                                               | P2       | Measured; fix needs a routing decision (section 15) |
| C4  | Sign-in email linked to "Community guidelines" and "Help & safety" pages that don't exist, and used Grinzu's tagline.                                                                                                                                                                                                                                                                                                                        | P2       | **Fixed** (earlier in this cycle)                   |
| C5  | Device boards had no navigation to the PDF Library, and on phones no way to rename or delete them. The boards' "Library" button opened shapes, not PDFs.                                                                                                                                                                                                                                                                                     | P1 (UX)  | **Fixed** (earlier in this cycle)                   |

## 4. Security review

**Fixed:**

- **C1:** migration `0013_lock_data_api.sql` revokes every privilege of `anon` and `authenticated`
  on all tables, sequences and functions, closes future tables by default, and turns on
  row-level security (with no policies) for the three tables that lacked it. After applying it
  locally, all three return 401 to the anon key; 0 tables lack RLS; 0 tables are readable by the
  browser roles. A new test (`packages/db/test/data-api.test.ts`) sets up a database with
  Supabase's open default grants, runs every migration and fails if any table is left open. It
  was confirmed to **fail without the fix** (listing exactly the three tables) and pass with it.

**Reviewed and found sound** (by reading the code; not penetration-tested):

- **API authorization.** Every board route goes through `requireBoard` (membership, and owner for
  owner actions). It answers 404, not 403, so it never reveals that a board exists. Book routes
  check ownership or `bookReadableBy`. Recordings check participation (`watchableSession`).
- **Calls.** Pulling a track checks that its owner is on the same board and still a member; every
  SFU call checks the session belongs to the caller.
- **Realtime.** Collab verifies the token on connect, checks membership per board, and opens a
  notebook only for its owner on a book they may read. View-only is enforced by the server: edits
  from read-only connections are dropped. Awareness messages are checked against their sender
  (`messages.ts`). There's a per-board connection cap (100) and a 16 MB message cap.
- **Uploads.** Images are type-checked by their content, not their name. PDFs go straight to
  storage through a signed URL limited to their size and type, then the API checks the bytes start
  with `%PDF-`. PDF.js runs with `isEvalSupported: false`.
- **Transport and headers.** Strict CSP (no third-party scripts besides Turnstile), HSTS,
  `frame-ancestors 'none'`, CORS limited to the web origin, auth headers redacted from logs,
  rate limits per person (300/min), Turnstile on sign-in. No secrets are tracked in git (only
  `.env.example` files).

**Open (not fixed):**

- SVG images are accepted. A crafted SVG can't run in the app (it's drawn on a canvas), but
  opening its signed URL directly would run its scripts on the storage origin. Low risk; serve SVGs
  with `Content-Disposition: attachment` or convert them to PNG on upload. **P2**
- No automated end-to-end tests of access boundaries across real HTTP and WebSocket. The API test
  covers several, but not every route. **P1**
- No external penetration test. **P1 before scale; not a blocker for a small beta.**

## 5. Performance

Measured on the hot paths during this cycle:

- **PDF reader** (earlier in the cycle): opening a 2,000-page PDF went from about 10 s to under
  2 s with range loading. Blank frames while scrolling fast went from 13% to 0% with the
  direction-aware page window.
- **Collab**, with the new load test (section 13): 200 people drawing non-stop on one server, with
  stroke delivery at p95 6 ms and p99 21 ms, at 21% of one CPU core on average.

Not measured yet: Core Web Vitals on real devices, API latency under load, bundle size budgets.
The landing page renders on the server and the board loads Excalidraw only on board pages.

## 6. Database

- **Indexes** cover every list, dashboard and lookup query in use: board owner and dashboard
  order, members by user and recency, sessions by board, the running-session unique index,
  session updates by session, books by owner, and expiry and archive cleanup.
- **Pools:** the API keeps 10 connections and collab 5 per server, through Supabase's transaction
  pooler (prepared statements off, as it requires).
- **Cleanup** runs once a minute behind a Redis lock, so only one API server runs it.
- **Watch:** `session_updates` grows by about 36,000 rows per recorded hour per board. Compact
  finished recordings into one stored object (**P2**). At the production maximum (10 API + 10
  collab servers) that's 150 connections, close to a small Supabase plan's pooler limit (**P2**,
  tune before scaling that far).

## 7. Realtime

- Isolation per board, authorization per connection, view-only on the server, connection and
  message-size caps, awareness spoofing checks, reconnect with state recovery (Yjs state vectors
  plus the IndexedDB cache).
- **Fixed:** C2 (the log flood with several servers).
- **Measured:** C3 (slower delivery across servers). Recommendation in section 15.

## 8. Whiteboard

- Remote changes never enter your undo history. Deleted shapes older than a day are pruned when a
  board loads. How often changes are sent scales with how much you're changing. Pointer updates are
  rarer the more people there are.
- Saves use the whole document. In the load test, boards reached about 130 KB after 45 s of four
  people drawing non-stop, and the database wrote about 5 KB/s per busy board. That's
  comfortable; the full-document cost would matter at about 10× the board size.

## 9. PDF workspace

- Private notes and flashcards live in each person's own notebook document. Shared highlights and
  bookmarks live in the reading room's document. They're stored separately, and the server
  enforces that only you can open your notebook.
- Notes made offline or during a dropped connection are kept in IndexedDB and synced when back
  online.
- **C1 meant other people could read private notes through Supabase's API: fixed.**

## 10. Calls

- **Present:** SFU with TURN fallback, automatic reconnect, receiving at most 6 cameras each (so
  cost grows linearly with group size), and server-side checks on who may pull which tracks.
- **Missing (P1):** a camera and microphone picker, which people need when the default device is
  wrong.
- **Missing (P2):** screen sharing.
- **Not tested:** real devices, real networks, strict firewalls, Safari on iOS. **(P0, see 14)**

## 11. UX (this cycle)

- **Navigation:** a unified sidebar signed in or out; device boards now have it too, plus their
  own actions on phones.
- **PDFs:** "Open a PDF" on the landing page; "Read a PDF" on an empty board; "Shapes" replaces
  the misleading "Library" button on boards.
- **Feedback:** cloud and device icons on every item; "Saved" appears only after the server has
  confirmed the change.
- **Landing:** redesigned around "Explain anything, together", with use-case pages and draft legal
  pages.

## 12. Tests executed (actual results, 11 December 2026)

| Check                                                                              | Result                                        |
| ---------------------------------------------------------------------------------- | --------------------------------------------- |
| Lint (`biome check .`, 235 files)                                                  | Pass                                          |
| Typecheck, all 6 packages                                                          | Pass                                          |
| `packages/db` tests (new: data API lockdown)                                       | 2 / 2 pass; confirmed failing without the fix |
| `apps/api` tests (real Postgres and Redis)                                         | 14 / 14 pass                                  |
| `apps/collab` tests (incl. two real servers sharing a board)                       | 15 / 15 pass                                  |
| `apps/web` tests                                                                   | 19 / 19 pass                                  |
| Production build (web)                                                             | Pass                                          |
| Docker images (api, collab), read-only filesystem, `/readyz`                       | Pass                                          |
| Terraform `fmt`, `validate` (dev, qa, prod), module tests incl. a mocked full plan | Pass                                          |
| Workflow lint (actionlint) on both repos                                           | Pass                                          |
| Manual browser checks (signed out, signed in, offline, phone size)                 | Pass for the flows changed this cycle         |
| End-to-end browser test suite                                                      | **None exists** (P1)                          |
| Calls on real devices or networks                                                  | **Not tested** (P0)                           |

## 13. Load test results

The tool is `apps/collab/load/boards.ts` (`pnpm --filter @mentroo/collab load`). It starts real
collab servers on a throwaway database, connects real Hocuspocus clients, and has everyone draw
non-stop: each stroke grows every 100 ms for 1–3 s, then a short pause.

**Environment:** Apple M1 (8 cores, 8 GB), Postgres 17 (Supabase local, in Docker), Valkey 8,
Node 24. The load generator ran in one process on the same machine. Its own event-loop delay is
reported, so a busy generator isn't mistaken for a slow server.

| Run                                    | Connections | Updates/s | Delivery p50 / p95 / p99 | Collab CPU avg / max | Collab memory | DB saves/s                | WAL/s  | Generator lag p95 |
| -------------------------------------- | ----------- | --------- | ------------------------ | -------------------- | ------------- | ------------------------- | ------ | ----------------- |
| 50 boards × 4, 1 server                | 200         | 1,486     | 1 / 6 / 21 ms            | 21% / 57%            | 292 MB        | 4.4                       | 0.2 MB | 2 ms              |
| 100 boards × 4, 1 server, recording on | 400         | 2,600     | 13 / 137 / 477 ms        | 43% / 110%           | 437 MB        | 8.8 (+712 recording rows) | 1.7 MB | 50 ms ⚠︎           |
| 50 boards × 4, 2 servers (Redis)       | 200         | 1,420     | 4 / 151 / 477 ms         | 35% / 82% (each)     | 240 MB        | 5.4                       | 0.2 MB | 18 ms             |

What this shows:

- **The first bottleneck is CPU on a collab server, not the database.** At 400 non-stop drawers
  with recording on, one server peaked above one core. Collab is single-threaded Node, so it
  scales by adding servers (autoscaling on CPU is configured).
- **The database is not under pressure at these levels.** Board saves are bounded (one per busy
  board every 10 s), and 0.2 MB/s of write-ahead log for 50 busy boards is small. Recording
  multiplies write volume by about 8×; that's the next database cost to watch.
- **Splitting a board across servers costs latency** (C3), because every server handles every
  change for its boards and relays it through Redis.
- **Caveats:**
  - The 400-connection run's delivery times are partly the generator's own delay (lag p95 50 ms).
  - A laptop core is faster than a 0.5 vCPU Fargate task, so production capacity per task will be
    lower; re-run in QA.
  - Real people draw in bursts, not non-stop, so real load per person is lower than this.

**Rough capacity estimate, an assumption to confirm in QA:** one 0.5 vCPU collab task should hold
about 100–200 people drawing at the same time with good latency, and many more who are on a board
but not drawing. Calls don't load collab at all.

Not load-tested yet: the API under concurrent use, PDF uploads in volume, the SFU with many calls,
reconnection storms.

## 14. Remaining issues

| Priority | Issue                                                                                                                                                             |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **P0**   | Calls on real devices and networks: **plan ready, automated fake-device test passes; manual matrix not run** ([call-test-plan.md](call-test-plan.md)).            |
| **P0**   | Error tracking: **done in code and tested** (Sentry, scrubbed); still to create the Sentry projects, set DSNs and alerts, and see a QA test error arrive.         |
| **P0**   | Backups: **runbook and drill done locally** ([backup-and-recovery.md](backup-and-recovery.md)); still to turn on Pro + PITR and run the **hosted** restore drill. |
| **P0**   | Legal: Privacy and Terms are drafts; a lawyer reviews them, then set `draft: false`.                                                                              |
| ~~P1~~   | Camera and microphone picker: **done** (switching without renegotiation, fallbacks, unplug recovery).                                                             |
| ~~P1~~   | End-to-end browser tests: **done**, 12 Playwright tests passing locally; nightly workflow ready (not yet run on GitHub).                                          |
| **P1**   | Load test in QA: **tool ready** (`load:hosted`, [load-testing.md](load-testing.md)); needs QA to exist.                                                           |
| **P1**   | Load test the API (dashboard, uploads) and reconnect storms.                                                                                                      |
| **P2**   | C3: keep each board's people on one collab server (section 15).                                                                                                   |
| **P2**   | Compact finished recordings into one stored object.                                                                                                               |
| **P2**   | SVG uploads: serve as attachment or convert to PNG.                                                                                                               |
| **P2**   | Database pool sizing against the pooler's limit before scaling past ~8 servers per service.                                                                       |
| **P2**   | Screen sharing.                                                                                                                                                   |
| **P3**   | Incremental board persistence (append changes, compact occasionally) if boards grow about 10× larger.                                                             |
| **P3**   | Excalidraw's attempt to load a font from esm.sh is blocked by the CSP (console noise only).                                                                       |

## 15. Infrastructure recommendations

- **Keep the current shape.** One AWS region (Mumbai), ECS Fargate for api and collab, ElastiCache,
  S3, Supabase, Vercel and Cloudflare Realtime. Nothing in the measurements calls for Kafka, extra
  databases or more services.
- **C3, keeping a board on one collab server:**
  - The simplest effective option is to send everyone on a board to the same collab task. A small
    router (or ALB listener rules keyed on a board-to-task mapping) can do it, as can running
    collab on fixed hostnames per shard with the API telling clients which one to use.
  - Until then, keep the Redis sync on (it's correct, just slower), and prefer fewer, larger
    collab tasks to many small ones.
- **Observability:** Sentry for errors, plus CloudWatch dashboards for ALB 5xx and latency (alarms
  exist), ECS CPU and memory, Redis memory, and Supabase database CPU and connections. Log active
  boards and connections from collab once a minute for a "concurrent collaborators" metric.
- **Cost watch:**
  - Cloudflare Realtime (per GB of call media, cut by the 6-camera cap and video off when hidden).
  - NAT gateways (the biggest fixed AWS cost outside prod; the S3 gateway endpoint already keeps
    storage traffic off the NAT).
  - Recording rows.
  - Rough AWS totals: dev ≈ $85, qa ≈ $160, prod from ≈ $230 a month (see `mentroo-infra`).

## 16. Estimated scaling limits (assumptions until confirmed in QA)

| Resource             | First limit                                            | Lever                                        |
| -------------------- | ------------------------------------------------------ | -------------------------------------------- |
| Collab CPU           | ~100–200 non-stop drawers per 0.5 vCPU task            | More tasks (autoscaling); C3 fix             |
| Database writes      | Recording rows at about 7 rows/s per recorded board    | Compact recordings; larger Supabase instance |
| Database connections | ~150 at 10 + 10 servers                                | Smaller pools or a bigger pooler plan        |
| Board size           | Full-document saves get costly around 1–2 MB per board | Incremental persistence (P3)                 |
| Calls                | SFU cost per GB; 6 cameras each                        | Already capped; quality settings             |

## 17. Production deployment checklist

- [ ] `mentroo-infra` applied for dev, then qa (runbook: `docs/setup.md`)
- [ ] Migrations through `0013_lock_data_api.sql` applied in every environment (the deploy does it)
- [ ] With the anon key, `/rest/v1/books` returns 401 in every environment
- [ ] SendGrid domain verified; sign-in code arrives
- [ ] Turnstile keys set (both or neither)
- [ ] Cloudflare SFU and TURN keys per environment
- [ ] Error tracking live in web, api and collab; alarm email confirmed
- [ ] Supabase Pro with backups and PITR for prod; one restore drill done
- [ ] QA: calls on real devices and networks; the load test run on Fargate
- [ ] Legal pages reviewed and `draft: false`; contact address confirmed
- [ ] Rollback tested: release an older SHA with "Release to production"

## 18. Release recommendation

- **Private beta (invited users, QA infrastructure): ready once the P0 items about calls and error
  tracking are done.** The core is sound, the critical data leak is closed and has a regression
  test, and the collab server has measured headroom well beyond a beta's needs.
- **Public launch: not yet.** It also needs backups with a restore drill, the legal review, the P1
  items (device picker, end-to-end tests, the QA load test on real infrastructure), and a week of
  beta use with monitoring showing no unexplained errors.
