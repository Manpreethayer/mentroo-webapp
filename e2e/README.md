# End-to-end tests

Real browsers (Playwright, Chromium) against the running local stack:

```bash
pnpm stack:up
```

```bash
pnpm dev
```

```bash
pnpm e2e
```

| File            | What it proves                                                                                                                                                                                           |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auth.spec.ts`  | Sign-in by email code (read from the local mail inbox), sign-out, sign-in prompts on cloud-only pages                                                                                                    |
| `board.spec.ts` | Two people drawing on one board live, both ways; persistence after reload; offline edits arriving after reconnecting; view-only enforced by the server (even against a forced edit); a stranger kept out |
| `pdf.spec.ts`   | Opening a PDF with no account (from the home page), bookmarks surviving reloads, account library upload, another account refused                                                                         |
| `call.spec.ts`  | Two people in a call through the real Cloudflare SFU with Chromium's fake camera and microphone; switching device mid-call; leaving. Skipped when the stack has no SFU keys                              |
| `phone.spec.ts` | Phone-size layouts (`pnpm e2e --project=phone`)                                                                                                                                                          |

Each run makes fresh accounts (`e2e-…@example.com`); nothing touches real users. Fake devices
can't stand in for real phones, Safari or real networks: those are in
[docs/call-test-plan.md](../docs/call-test-plan.md).
