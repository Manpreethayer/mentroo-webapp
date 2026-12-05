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
- **Reading PDFs together.** Read opens a PDF beside the board or over it (always over it on
  phones). The browser uploads the file straight to storage through a signed URL that only
  accepts that size and type, and the API then checks it's a PDF (`routes/documents.ts`); the
  bytes never pass through the API. PDF.js renders pages on demand, with its worker and data
  served from our origin (`scripts/copy-assets.mjs`). The board's Yjs doc lists its PDFs and holds
  everyone's highlights, pen marks and named bookmarks, in PDF points so they stay put at any
  zoom; Ctrl/⌘+Z undoes your own. Your page is in presence, so Follow (and Present) turn pages
  with whoever you follow, and the laser works on pages; the host's page is also written to the
  doc, so recordings show what was being read. "Continue where I left off" is kept per browser.
  A page, or a part of one with its marks, can be copied onto the board as an image.
- **Your notebook.** Next to the board's shared doc, each person has a private Yjs doc on each
  board, named `<boardId>.<userId>` (`notebooks` table): their own marks, how far they've read
  each PDF, and their flashcards. Only they can open it (the collab server checks the name
  against their sign-in), it's writable even on a view-only board, it isn't recorded, and it
  syncs across their devices. In the reader, new marks go to everyone or only you; click a
  highlight to add a note or make a flashcard. Notes list and export as Markdown. Flashcards use
  a simple Leitner schedule (`lib/flashcards.ts`).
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

- **api, collab:** ECS Fargate behind the ALB (`api.<domain>`, `collab.<domain>`; 1-hour idle
  timeout for WebSockets; health checks on `/readyz` and `/healthz`). Build with
  `docker build -f docker/node-service.Dockerfile --build-arg APP=api .` (or `APP=collab`).
  For more than one collab task, set `COLLAB_REDIS_SYNC=true`.
- **web:** any Next.js host (Vercel like Grinzu, or Amplify). Set `NEXT_PUBLIC_*` including
  `NEXT_PUBLIC_STORAGE_ORIGIN` (the S3 bucket origin, for the security policy) and a real
  `NEXT_PUBLIC_TURNSTILE_SITE_KEY`.
- **Supabase:** email OTP with the template in `supabase/templates/otp.html`, anonymous sign-ins
  on (raise their hourly limit per address from 30: a school or office shares one), Turnstile on, `mailer_autoconfirm = false` (otherwise guests can attach any email without
  a code).
- **S3:** three private buckets, `board-files`, `recordings` and `documents`. Set `S3_*` without
  an endpoint. Browsers upload PDFs to `documents` directly and read them with range requests,
  so it needs CORS for the web origin: `PUT`, `GET` and `HEAD`, allowed headers `content-type`
  and `range`, exposed headers `content-length`, `content-range` and `accept-ranges`.
- **Cloudflare DNS:** point `api` and `collab` at the ALB as DNS-only (grey cloud).
- **Secrets:** a long random `INVITE_SECRET` (changing it invalidates shared links).

## Not done yet

- Terraform for Mentroo's environments (copy `sidequest-infra`'s modules and add the collab
  service and S3 buckets).
- Calls are tested locally only (two browser tabs with generated audio and video, through the real
  Cloudflare SFU and TURN): not yet with real cameras, phones or networks behind strict NATs.
- Sign-in emails need a real email provider; privacy policy and terms; error monitoring.
- The free plan's board limit (`LIMITS.freeBoards`) isn't enforced.
