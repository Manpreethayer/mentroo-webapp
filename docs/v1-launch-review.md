# V1 launch review

20 December 2026 · Feature freeze. This is a local QA candidate. Hosted sign-off is pending.

## Frozen scope

V1 includes device boards, email sign-in, image uploads, collaborative drawing, Collections,
role-based sharing and invitations, private duplication, opt-in cloning, branded QR cards and
My Page with link previews, featured work and private Insights. Accept only launch-blocking fixes during QA.
Keep `NEXT_PUBLIC_MENTROO_FEATURES` empty on web, API and collab. Calls, recordings, reading,
study tools and the extra audience pages stay disabled. See [release settings](../README.md#v1-release).

## Production-only launch

1. Restrict public access during initial verification. Use synthetic data and the
   [security runbook](security-and-privacy.md). Check backups, the sender, live Turnstile,
   Sentry, storage origins and domains. Confirm the policy approvals and agreement version
   before building the production revision.
2. In `mentroo-infra`, set `TF_ENVIRONMENTS` to `["prod"]`. Review the private plan for
   `mentroo-prod` and manually apply from main. Only the `infra-prod` GitHub Environment
   needs a Terraform token. See the infra repository's `docs/setup.md`.
3. Set `DEPLOY_ENVIRONMENTS` to `["prod"]` in `mentroo-webapp`. Check the successful **Deploy**
   run on main and exercise **End-to-end** on the selected commit. Record both remote SHAs.
4. Approve that full app SHA in the `prod` environment variable `LAUNCH_APPROVED_SHA`.
   Run **Release to production** manually on main with the same SHA. This mode skips only
   the live QA comparison. It still verifies build success, approval, policies, task settings,
   migrations, Data API access, both ECS revisions and the web release header.
5. Complete the hosted checks below before opening access. Use disposable local or isolated
   resources for load tests, outage simulations and restore drills. Never run destructive
   exercises against live user data. On failure keep access restricted, inspect the active
   service revisions and restore a compatible approved release if available.

## Optional staged rollout after dev and QA are provisioned

Use restricted access and synthetic data. Follow the [privacy and incident runbook](security-and-privacy.md).
Use the same policy version across the web, API and collaboration services. Test existing
accounts and guests with no acceptance as well as new accounts.

1. Record both full remote commit SHAs and check that migrations and their metadata are included.
2. Review the matching `mentroo-infra` plan for dev and QA. Check the database target and backup,
   the verified sender and SendGrid key, both Turnstile settings, storage origins, domain names and
   Sentry. Confirm the invitation sender and SMTP secret reference reach the new API task definition.
   Keep the existing `INVITE_SECRET`. Apply the reviewed infrastructure first. Set the infra repo's
   `TF_ENVIRONMENTS` to `["dev","qa","prod"]` for the full staged path.
3. Set `DEPLOY_ENVIRONMENTS` to `["dev","qa"]` in the application repo. Run [CI](../.github/workflows/ci.yml)
   and [End-to-end](../.github/workflows/e2e.yml) on the candidate. The latter runs on demand or nightly.
   The [Deploy workflow](../.github/workflows/deploy.yml) runs on main and promotes dev before QA.
4. [Deploy environment](../.github/workflows/deploy-env.yml) checks ECS task settings and builds the
   web client before migrating. Verify migrations through [0019](../packages/db/migrations/0019_agreements.sql) applied,
   the Data API check passed, both ECS services kept their intended task revisions, both `/readyz`
   responses returned `ok: true` with the target SHA, and the web `X-Mentroo-Release` header matches.
5. Stop on a failed gate. Inspect ECS events, active task ARNs and logs for partial rollout.
   Restore the previous working service revisions and web deployment if needed. Leave additive
   migrations in place. Check new private boards and existing links with an older tab open before
   resuming. A rollback to pre-0017 code needs separate access review because it predates sharing roles.
   Do not run the manual [production workflow](../.github/workflows/release.yml) until the checks
   below pass. It rechecks the full SHA against the QA web header and both readiness responses.
   Keep `WEB_URL`, `API_URL` and `COLLAB_HTTP_URL` configured on the QA environment.

## Before public access

- [ ] **Approve the public copy.** Review [privacy](../apps/web/src/app/privacy/page.tsx) and
      [terms](../apps/web/src/app/terms/page.tsx). Confirm the contact inbox works. Update
      [the contact, effective date and draft flag](../apps/web/src/lib/legal-config.json)
      if needed. Resolve the operator, named grievance officer and address disclosure questions
      in the [security runbook](security-and-privacy.md) before approving public access.
      Bump `AGREEMENT_VERSION` for any material revision and verify the reviewed build.
- [ ] **Exercise the response process.** Check all inboxes, escalation, log retrieval, removal,
      rights requests and restore with re-deletion. Record sign-off in the restricted release record.
      Keep the approval tied to the tested revision. Clear it if approval is withdrawn.
- [ ] **Exercise a real invite.** Apply the Terraform task definition before deploying the API.
      Verify `INVITE_SMTP_URL`, `INVITE_FROM`, `INVITE_REPLY_TO` and the deployed `WEB_URL`.
      Check production codes and invitations come from `notifications@mentroo.com`.
      The code email's support link and the invitation's Reply button should open a
      draft to `support@mentroo.com`. Never send a code to support.
      Check an email invitation with a verified recipient, confirm a link reset keeps that
      person’s role and verify that a different account cannot open the restricted link.
      Confirm email codes arrive, guest entry works and any configured
      Turnstile challenge completes. Use separate profiles for the owner and guest. Share a
      collection, add a board, change edit access to view and make it private. Check the open guest
      session and old link. Use a board without a separate direct invite for this check.
- [ ] **Check duplication and cloning.** Start with cloning off. Enable it for a viewer, clone
      a collection with images, then disable it. Confirm the new copy remains private and editable,
      a second clone is refused and the images load after deleting a disposable original.
      Check the deployed storage role can copy objects within the board-files bucket.
- [ ] **Publish a test page.** Verify the public link and card on the deployed domain, including
      a cropped photo, a hidden link and a featured collection. Use a signed-out browser and
      confirm later additions are absent. Scan the QR code, unpublish and reopen the link.
      Confirm no personal data remains accessible at the profile, photo or drawing endpoints.
- [ ] **Verify the editor against the live site.** Set `NEXT_PUBLIC_APP_URL` to the environment's
      public origin before building. Compare the editor address, confirmation, share URL, QR and
      social preview on that domain. Change the username and let it autosave. Reload and verify
      the unpublished warning persists and Share still uses the old URL. Undo the change, then
      publish a new edit. Check the editor preview has no creation prompt, the owner sees
      “Edit my page” on the live site and other visitors see “Create your page on Mentroo”.
- [ ] **Check private Insights.** Visit a published test page signed out, follow a link and open
      featured work. Check both periods in the owner's editor. Verify another account sees only its
      own totals and the editor preview leaves counts unchanged.
- [ ] **Check storage and mobile.** From the deployed site, upload a photo, reopen it on another
      device and verify the thumbnail after clearing the board. Confirm bucket CORS. On iPhone
      Safari and Android Chrome, test touch drawing, pinch zoom, an offline reload after initial
      caching, reconnection and recovery of offline edits. Local phone tests use Chromium emulation.
- [ ] **Verify operations.** Trigger a controlled test error and confirm Sentry receives it and alerts the
      team. Check database backups and object recovery with the [restore drill](backup-and-recovery.md).
      Run the [hosted load test](load-testing.md) on isolated test infrastructure at the expected launch concurrency.
      Check delivery times, disconnects, database connections and storage growth. Include signed-in
      dashboard and board traffic. Each authenticated API request now checks the account by ID in
      `auth.users`. Confirm the hosted database role can read this table and monitor pool wait time.
- [ ] **Exercise session recovery.** Sign out with Insights and a cloud board open in other tabs.
      Confirm both hide private content. Delete a disposable account on a second device, reload
      the first device and confirm sign-in works. Repeat with offline edits on a separate account
      and confirm the pending-work warning appears before sign-out.

## Local checks on 20 December

Migration 0019 adds versioned acceptance records. Lint, type checks, schema generation, build,
108 unit and integration tests, two deployment script tests and all 22 local REST checks passed.
Terraform validation passed for all three environments and 11 mock-provider tests passed.
These checks do not establish hosted readiness. Run the complete CI and browser workflows
on the release commit and verify live Turnstile before promotion. CI checks production
dependencies with `pnpm audit --prod --audit-level high`. Review lower severity findings too.
The local registry timed out during the audit. Browser tests verified the six policy pages on
Chromium, phone emulation and WebKit, plus blocked verification and offline reopening.
The full browser run did not pass. Turnstile loading and OTP requests timed out, including
HTTP 504s from the local Auth endpoint with a test widget. Repeat sign-in, returning-user review,
account deletion, guest joins, collection sharing, cloning and live drawing on the hosted candidate.
The web build preceded the last crawler-header change. The final header and production guards
were checked in unit tests. Rebuild on CI before deployment.

## Historical local evidence on 18 December

- The My Page follow-up passed lint, type checking, the production build, 42 API and 28 web
  tests, six targeted development browser checks and four production browser checks. The editor
  was exercised at `localhost:3100` and `127.0.0.1:3102` in Chromium and WebKit. It uses the same
  site as the share link. The API now provides an authenticated `GET /v1/me/page/publication`
  and compares the saved draft with published content. No additional migration is required.

### Freeze baseline

- Frozen install, lint, type checks, 97 unit and integration tests, two Data API deployment tests,
  schema drift check and monorepo production build passed. Both `pnpm audit` and `pnpm audit --prod`
  reported zero known vulnerabilities at the time of the freeze.
- Local migrations reached 0018. The public key could access none of 21 REST table paths.
  The REST index listed no resources and local GraphQL was explicitly disabled. Repeat the
  [Data API check](../scripts/check-data-api.mjs) on the hosted project.
- The baseline browser run passed 65 scenarios. Six were skipped for production-only or disabled
  features. After fixes, 22 focused development checks passed across desktop Chromium, phone
  emulation and WebKit. Five more focused checks passed after the session recovery fix,
  including pending drawings, failed uploads and unsaved page edits.
  The final production web build passed 13 browser checks against local
  services, including sign-out across tabs, recovery after account deletion, live drawing,
  offline reopening, menus and private Insights. Run the full suite on the deployment commit.
- Both new Linux amd64 images ran as unprivileged users with read-only filesystems on an isolated
  Docker network. With Postgres and Valkey available, both services returned 200 for liveness and
  readiness. During a Postgres outage liveness stayed at 200 and readiness returned 503.
  Both recovered to 200. This drill covered connectivity. Migration checks ran separately.
- Terraform formatting, validation of dev, QA and prod and seven mock-provider tests passed.
  No hosted plan or apply ran. The production workflow check accepted matching QA versions and
  rejected a short SHA, an unhealthy service and a mismatched revision on each of the three services.

## Earlier local measurements

- A seeded upgrade through 0017 preserved prior link roles, versions and members. New boards
  defaulted to private. A build with a missing public key failed as intended. The test release
  header matched.
- A fresh browser loaded a published profile and outbound links with JavaScript disabled.
  With scripting enabled it downloaded the QR code and left offline caches empty. The
  signed-out viewer rendered both a drawn shape and the uploaded PNG. The hosted load
  check should include profile requests, card generation and image-heavy featured work.
- Both [production offline tests](../e2e/offline.spec.ts) passed in three consecutive runs,
  including duplication of a collection while disconnected.
  The browser must finish caching the page scripts and drawing tools before going offline.
  A clean Chromium dashboard cached 58 static assets totalling 3.43 MB, down from 250 assets
  totalling 11.72 MB. This measures stored bytes. Network transfer and browser storage quotas vary.
  Repeat the tests after bundler upgrades because the manifest reads generated chunk references.
- The local 30-second drawing test used 20 boards, four participants per board and two
  collaboration servers. Across 53,970 deliveries the median was 2 ms, p95 was 5 ms and p99
  was 7 ms. The test excludes public network latency and hosted capacity limits.

See [browser test instructions](../e2e/README.md) and the [earlier readiness report](release-readiness.md)
for setup and operational details.
