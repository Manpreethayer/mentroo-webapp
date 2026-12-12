# Mentroo

A live whiteboard with the call built in, for two people or a whole group. Each person, group or
project has one board that every session goes on, and any session can be replayed: the strokes
and the voice together. 1:1 or a group is just who the host invites.

**Words.** The product is not classroom-only. The UI and the code use the same words:
**host** (the board's owner, `role: 'owner'`), **participants** (everyone who joined with the
link, `role: 'participant'`) and **recording** (a recorded stretch of time on a board). Code calls
a recording a session (the `sessions` table) and watching one a replay; people never see those
words. The SFU's own "sessions" are always called media or SFU sessions. A board is on the host's
dashboard once it's saved (`boards.saved_at`); quick boards have no `saved_at`.

## How it fits together

```
 Browser: Next.js + Excalidraw + Yjs + WebRTC
   │ HTTPS             │ WSS (Yjs + awareness)      │ media (SRTP)
   ▼                   ▼                            ▼
 apps/api :4100     apps/collab :4101          Cloudflare Realtime SFU + TURN
 (Fastify)          (Hocuspocus)                     ▲
   │  SFU broker ───────────────────────────────────┘  (app secret stays server-side)
   ├── Supabase Postgres + Auth (email code, anonymous guests)
   ├── Valkey/Redis (SFU locks, session signals, rate limits)
   └── S3 (images, session audio). Locally: Supabase Storage's S3 endpoint
```

| Folder            | What it is                                                                                                                  |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `apps/web`        | Next.js app: landing, sign-in, dashboard (boards, replays, shared, deleted), board (`/b/:id`), replay                       |
| `apps/api`        | REST API: profiles, boards, invites and people, sessions and audio, images, SFU broker, cleanup of expired guest boards     |
| `apps/collab`     | Hocuspocus server: board documents (stored in `board_docs`), session recording (`sessions.start_state` + `session_updates`) |
| `packages/shared` | Zod contracts, the Yjs document layout, constants                                                                           |
| `packages/auth`   | Supabase JWT verification + Fastify plugin (from Grinzu)                                                                    |
| `packages/db`     | Drizzle schema and SQL migrations                                                                                           |

### Key decisions

- **Board sync.** The Yjs doc holds `Y.Map<elementId, element>`. Excalidraw already resolves
  concurrent edits per element by `version` (then `versionNonce`), so each element is one map
  value and the newest wins, by the same rule on every screen. Remote changes never enter your
  undo history. How often you send depends on how much you're changing. Shapes deleted over a day
  ago are dropped when a board loads. See `apps/web/src/lib/board-sync.ts`.
- **Presence.** Yjs awareness carries each person's cursor and laser (with the button state
  Excalidraw needs to draw a remote trail), their selection, "away" while their tab is hidden,
  and follow mode: Follow in the People panel makes your view track theirs; they publish their
  visible area only while someone follows them. Pointers are sent less often the more people are
  there, so traffic stays bounded (a board holds 100 people). See `apps/web/src/lib/presence.ts`.
- **Present mode.** The host presses Present and everyone else follows their view, late joiners
  included. Excalidraw frames are the slides, in the order they were made; with no frames it is
  just "follow me". On a slide the host sends the frame's bounds, so each screen fits the slide
  to its own size; once the host pans or zooms, followers get exactly what the host sees.
  Anyone can scroll away and press Follow to come back. Frame names and outlines are hidden
  while presenting. Only a host's `presenting` counts (the server checks the `owner` flag).
- **Calls.** One `RTCPeerConnection` per person on the Cloudflare SFU. Who is in the call, and
  their SFU session, travels in Yjs awareness, so the board's socket is also the signaling
  channel. The API checks that you only pull tracks from people on the same board.
  See `apps/web/src/lib/call.ts` and `apps/api/src/routes/media.ts`.
- **Groups.** Anyone with the invite link joins the board and the call. Everyone is heard;
  each person receives only the cameras on their screen, at most 6 (none while video is hidden),
  so a big group costs linearly, not quadratically, on the SFU. The host can turn off "Everyone can draw" (enforced by the collab
  server: read-only connections' edits are dropped), ask one person or everyone to mute (they can
  unmute themselves, like Meet), and remove someone (instant; reset the link to keep them out).
- **Replay.** When a session starts, the collab server saves the board as it is
  (`start_state`), then appends every change with its time (merged per 100 ms, written once a
  second; see `session-log.ts`). A session nobody has been on for 15 minutes ends by itself.
  Audio is recorded in the host's browser (their mic plus everyone they hear, mixed) and
  uploaded in 10 s chunks. Replay = start state + changes up to time _t_, in sync with the audio.
- **Books.** Books (PDFs) belong to people, not boards: Books in the sidebar is your library,
  and a book opens on its own page (`/read/<id>`). The browser uploads the file straight to
  storage through a signed URL that only accepts that size and type, and the API then checks
  it's a PDF (`routes/books.ts`); the bytes never pass through the API. The browser also draws
  page one as the cover. Books go up to 500 MB, libraries to 10 GB. PDF.js renders pages on
  demand, with its worker and data served from our origin (`scripts/copy-assets.mjs`). Big books
  stay fast: only the pages near the screen are drawn, and the thumbnails are virtualized; the
  reader fetches just the parts of the file it needs (range requests); a book's link stays the
  same for hours and uploads are marked immutable, so reopening one reuses the browser's copy;
  at most two books stay open, and pages off screen give their memory back.
- **Reading together.** A book is read together in its own reading room, not on a drawing
  board: "Read together" makes one per book (a `boards` row with `kind = 'reading'`, linked in
  `board_books`), so it gets a board's people, invite link, call, view-only switch and recording,
  with the book full screen instead of a canvas. Everyone in the room may read the book
  (`bookReadableBy` in `@mentroo/db`, used by the API and the collab server). The room's Yjs doc
  holds shared highlights, pen marks and named bookmarks, in PDF points so they stay put at any
  zoom. Your page is in presence: Follow someone in People and your page turns with theirs, and
  when the host leads, everyone follows (`lib/room-follow.ts`); the laser works on pages. The
  host's page is also written to the doc, so recordings show what was being read. Rooms don't
  appear on the Boards pages; people invited to one find it on Books, under Shared with me.
- **Recent.** The sidebar lists the boards and books you opened lately, labelled, newest first,
  up to 50 (`routes/recents.ts`); the Boards and Books pages have the rest.
- **Your notebook.** Each person has a private Yjs doc per book, named `<bookId>.<userId>`
  (`book_notebooks`): their own marks and notes, progress, flashcards and bookmarks, the same
  alone or on any board. Only they can open it, only while they can read the book; it's
  writable even on a view-only board, isn't recorded, and syncs across their devices. The
  library list reads progress and cards due from it on the server (`notebook-summary.ts`).
  Flashcards use a simple Leitner schedule (`lib/flashcards.ts`).
- **On this device (no account).** The app is the same signed in or not: one sidebar, Boards
  and Library. Signed out, they hold what's kept in this browser: no account, no server,
  private, and it works offline. Signed in, they show the account's and this device's together
  (a cloud or drive icon on each), and New board asks which. Recordings, Shared with me and
  Deleted ask you to sign in (`components/app/sign-in-prompt.tsx`). Boards and PDFs on the device
  live in IndexedDB (`lib/local/store.ts`): the lists, PDF files and board images in one
  database, and each board's drawing and each PDF's notebook as a Yjs doc saved with
  y-indexeddb, the same shape as in the cloud, so syncing them needs no conversion. They are
  named `mentroo-local…`, so signing out (which clears `mentroo:` copies) leaves them. The app
  asks the browser to keep this storage, and remembers who was signed in so it opens offline. A
  service worker (`public/sw.js`, production only) keeps the app's code, PDF.js and fonts, and
  the app's pages; the first visit fetches all the built files listed at `/offline-files.json`,
  so every page opens offline afterwards (in-app links offline fall back to a full page load).
  The app is installable. Data in one browser isn't visible in another: "Back up this device" in
  the sidebar's menu makes one zip of everything here (PDFs, boards as `.excalidraw` files, plus
  Mentroo's own `.yjs` copies; `lib/zip.ts`, `lib/local/backup.ts`), and "Restore a backup"
  brings it back, merging with what's already there. Signed in, they move into the account
  (`lib/local/move.ts`: "Move all" on Boards, an item's menu, or Share): each goes through the
  usual API, storage and collab paths, notebooks are re-pointed at the new PDF's id, and the copy
  here is removed only after the server has all of it. Old `/local/…` links lead to the
  account's copy; `/local` itself leads to Boards.
- **Guests.** "Start a session" works without an account (Supabase anonymous sign-in). A guest's
  board expires after 7 days and a guest session ends after 60 minutes. Signing in links an email
  to the _same_ user, so the board and its replays carry over. Watching replays needs an
  account; that's the moment we ask. Participants never need an account.
- **Security.** Every table has RLS on with no policies, so nothing is reachable through
  Supabase's Data API; the services connect as the database owner. Invite tokens are HMACs in the
  URL fragment, and resetting the link invalidates old ones. Turnstile protects every sign-in.
  The collab server checks every client message (`messages.ts`): clients can't broadcast
  stateless events (only the server sends "removed", "muted" and settings), and can only set
  presence for their own connection, as themselves, with their real role. View-only is enforced
  there too; turning drawing back on re-syncs participants so a dropped edit can't stall them.

## Run it locally

Needs Node 24 (`.nvmrc`), pnpm (`corepack enable`) and Docker. Mentroo uses its own ports
(web 3100, api 4100, collab 4101, Supabase 5532x, Valkey 6380), so it runs next to Grinzu.

```bash
pnpm install
```

```bash
cp .env.example .env && cp apps/web/.env.example apps/web/.env.local
```

```bash
pnpm stack:up
```

Put the keys from `pnpm stack:status` into the env files: `S3_PROTOCOL_ACCESS_KEY_ID` and
`S3_PROTOCOL_ACCESS_KEY_SECRET` go into `.env`, and `PUBLISHABLE_KEY` into
`apps/web/.env.local`. Then:

```bash
pnpm db:migrate
```

```bash
pnpm dev
```

Open http://localhost:3100. To be two people at once, open the invite link on
`http://127.0.0.1:3100` (a separate origin gets its own session). Sign-in codes land in the local
inbox at http://127.0.0.1:55324.

### Tests

```bash
pnpm test
```

They use the local stack: each file makes its own database and drops it. One runs two real collab
servers side by side. Without Postgres running, the tests that need it are skipped.

### Load test

```bash
BOARDS=50 PEOPLE=4 SECONDS=45 pnpm --filter @mentroo/collab load
```

Many boards with several people drawing non-stop, against real collab servers it starts itself on a
throwaway database. It reports stroke delivery times, collab CPU and memory, and database writes.
`SERVERS=2` shares boards through Redis; `RECORD=1` records every board. Results and limits:
[docs/engineering-audit.md](docs/engineering-audit.md).

### Calls need Cloudflare keys

Without them, boards, sessions and replays all work, but "Join call" says calls aren't set up.
In the Cloudflare dashboard → Realtime, create an **SFU app** and a **TURN key** for Mentroo
(one per environment, separate from Grinzu's), then set in `.env`:

```
CLOUDFLARE_SFU_APP_ID=…
CLOUDFLARE_SFU_APP_SECRET=…
CLOUDFLARE_TURN_KEY_ID=…
CLOUDFLARE_TURN_API_TOKEN=…
```

## Deploying (same shape as Grinzu)

Hosted environments (dev, qa, prod) are created by Terraform in the separate **`mentroo-infra`**
repository; its `docs/setup.md` is the step-by-step runbook, from accounts and keys to the first
deploy. This repository's workflows then deploy onto them:

| Workflow         | When                    | What                                                                                                                                                     |
| ---------------- | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ci.yml`         | Every pull request      | Lint, typecheck, tests (real Postgres and Redis), build, migrations up to date, Docker builds                                                            |
| `deploy.yml`     | Every merge to `main`   | CI, then the `api` and `collab` images built once (GHCR), then dev, then qa                                                                              |
| `deploy-env.yml` | Called by the two above | Copies the images into the environment's ECR, runs migrations, rolls out ECS, deploys the web app to Vercel, checks every service reports the new commit |
| `release.yml`    | By hand                 | Releases a commit already running in QA to production                                                                                                    |

The repository variable `DEPLOY_ENVIRONMENTS` (`["dev"]`, then `["dev","qa"]`) says which
environments exist; unset, merges only build images. Everything else the deploy needs (AWS role,
ECR, ECS, Vercel ids, the migration URL) Terraform writes onto each GitHub Environment.

What runs where:

- **api, collab:** ECS Fargate behind an HTTPS load balancer, at `api.<domain>` and
  `collab.<domain>` (1-hour idle timeout for board sockets; health checks on `/readyz`, which
  also reports the running commit). Images: `docker/node-service.Dockerfile` with `APP=api` or
  `APP=collab`. Collab tasks share open boards through Redis (`COLLAB_REDIS_SYNC=true`).
- **web:** Vercel, with the `NEXT_PUBLIC_*` settings set by Terraform (including
  `NEXT_PUBLIC_STORAGE_ORIGIN`, the buckets' origins, for the security policy).
- **Supabase:** email codes with `supabase/templates/otp.html` (Terraform installs the same file),
  guest sign-ins on (300 per hour per address: a school or office shares one), Turnstile, and
  `mailer_autoconfirm = false` (otherwise guests could attach any email without a code).
- **S3:** three private buckets (`board-files`, `recordings`, `documents`) with CORS for the web
  origin. The API signs URLs with the tasks' IAM role, so there are no S3 keys.
- **Secrets:** in AWS Secrets Manager. `INVITE_SECRET` is generated once by Terraform and kept
  (changing it invalidates shared links).

## Not done yet

- Calls are tested locally only (two browser tabs with generated audio and video, through the real
  Cloudflare SFU and TURN): not yet with real cameras, phones or networks behind strict NATs.
- Error monitoring; the privacy policy and terms are drafts awaiting review.
- The free plan's board limit (`LIMITS.freeBoards`) isn't enforced.
