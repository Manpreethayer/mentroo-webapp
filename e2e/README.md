# End-to-end tests

Real browsers (Playwright, Chromium and WebKit) against the running local stack.
The default suite exercises the boards and collections release. PDF and video cases run when enabled.
Use the same `NEXT_PUBLIC_MENTROO_FEATURES` setting for the app and the test command.
See the [release flags](../README.md#v1-release).

```bash
pnpm stack:up
```

```bash
pnpm dev
```

```bash
pnpm e2e
```

For the Safari engine check, run `pnpm exec playwright install webkit` once and then
`pnpm exec playwright test --project=webkit`. The tests check republished profile layouts
and collection QR downloads when an owner changes access on a narrow screen.

| File                    | What it proves                                                                                                                                                                                           |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auth.spec.ts`          | Email codes, verification timeouts, autofill, cross-tab sign-out, recovery after account deletion and sign-in prompts on cloud-only pages                                                                |
| `board.spec.ts`         | Two people drawing on one board live, both ways; persistence after reload; offline edits arriving after reconnecting; view-only enforced by the server (even against a forced edit); a stranger kept out |
| `board-help.spec.ts`    | Shapes opens the library, Search remains available and the shortcut guide works from the menu, desktop Help button and phone sidebar                                                                     |
| `pages.spec.ts`         | My Page draft and live states, private saves, visitor and owner actions, published drawings, QR downloads, photo removal on unpublish and mobile editing                                                 |
| `member-access.spec.ts` | Owner-only member search and removal, invite resets, and revocation of live and offline access on boards and collections                                                                                 |
| `qr-invites.spec.ts`    | Board and collection card downloads, matching board and dashboard codes, invite resets and saved collection permissions                                                                                  |
| `copies.spec.ts`        | Independent board and collection copies, sharing switches, device duplication and view-only cloning                                                                                                      |
| `collections.spec.ts`   | Sharing, live permissions, moving and restoring boards, and transferring a device collection into an account                                                                                             |
| `sketch.spec.ts`        | Landing sketch, editing tools, cursor and touch drawing                                                                                                                                                  |
| `release.spec.ts`       | Feature visibility and disabled routes                                                                                                                                                                   |
| `dashboard.spec.ts`     | Board tabs, restore, phone settings and account deletion safeguards, offline creation and reconnect                                                                                                      |
| `images.spec.ts`        | Image recovery after failed uploads, sign-out warning, safe retry after an interrupted move to an account                                                                                                |
| `pdf.spec.ts`           | Opening a PDF with no account (from the home page), bookmarks surviving reloads, account library upload, another account refused                                                                         |
| `call.spec.ts`          | Two people in a call through the real Cloudflare SFU with Chromium's fake camera and microphone; switching device mid-call; leaving. Skipped when the stack has no SFU keys                              |
| `legal.spec.ts`         | Public policies, reporting links, small-screen age and terms checks and review of a new agreement version                                                                                                |
| `phone.spec.ts`         | Phone layouts, touch drawing, undo, pinch zoom and simulated pen input (`pnpm e2e:phone`)                                                                                                                |

The service worker only runs in production. After `pnpm build`, start a second local server
with `pnpm --filter @mentroo/web exec next start --hostname 127.0.0.1 --port 3102` and run
`E2E_PRODUCTION=1 E2E_BASE_URL=http://127.0.0.1:3102 pnpm exec playwright test e2e/auth.spec.ts e2e/offline.spec.ts e2e/production-board.spec.ts e2e/menu-layout.spec.ts`.
Keep the local API, collab and mail inbox running. Set the local stack's public Supabase key before building.
The production checks inspect the rendered drawing layer. The broader development suite relies on
Excalidraw's development-only `window.h` object.
These tests disconnect the browser after warming a fresh cache and reopen device boards from
both the dashboard and the landing page.

Each run makes fresh accounts (`e2e-…@example.com`); nothing touches real users. Fake devices
can't stand in for real phones, Safari or real networks: those are in
[docs/call-test-plan.md](../docs/call-test-plan.md).
