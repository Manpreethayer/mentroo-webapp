# Security and privacy release runbook

## Restricted release checks

For the first production-only launch, run the local checks first. Use the restricted production
deployment for hosted verification with synthetic accounts. Keep destructive drills isolated.
When a separate QA environment exists, run these checks there before promotion.

Use the [deployment checklist](v1-launch-review.md) with synthetic accounts, boards and reports.
Restrict web, API, collaboration and storage access to the QA team at the hosting or network
layer. Verify from outside that the restrictions work, including direct URLs and WebSockets.
A draft banner and crawler directives do not restrict access. Do not open registration to the
public while these checks are pending.

1. Back up the target database and verify recovery. Apply migrations through
   [0019](../packages/db/migrations/0019_agreements.sql) before starting the matching services.
   It adds an RLS-enabled acceptance table. Never backfill acceptance on behalf of existing users.
   Keep the release coordinated. An older client may need to reload to review terms. Preserve
   offline edits before reload. An older backend would omit enforcement.
2. Check all seven public information pages and the report link on a published page on phone,
   desktop and Safari. Only a validated public handle should enter the report subject.
   Report links open the visitor’s email app. There is no automatic submission or case queue.
3. Test email codes and guest invitations with the target environment’s live Turnstile pair. Verify blocked
   verification stops sign-in. Test agreement accepted, missing, outdated and declined.
   Check that the API denies access, collaboration denies new connections and declining still
   permits a deletion request. Verify account deletion invalidates access on a second device.
   A version change does not itself disconnect already open sockets. Drain old tasks during rollout.
4. Confirm the hosted Data API check, signed file expiry, unpublishing, share revocation, clone
   defaults, private Insights and offline recovery. Inspect a synthetic failure in all log sinks.
   Exclude credentials, invitation links, request bodies, private text and email addresses.
   Protect traces, CI artifacts and support tickets too. Test alerts all the way to a human.
5. Record the environment, two commit IDs, migration, time, evidence, named reviewer, findings
   and rollback decision in a restricted release record. Never paste secrets or user data.

## Before public access

- The V1 terms allow parent-supervised drawing on signed-out device boards. Adults manage
  accounts, guest sessions, sharing and publishing. Have Indian counsel confirm
  operator, governing terms, user locations, lawful purposes, applicable laws and commencement
  dates, intermediary classification, age safeguards and any additional disclosures or languages.
  Review the [DPDP Act](https://www.meity.gov.in/static/uploads/2024/02/Digital-Personal-Data-Protection-Act-2023.pdf)
  and [commencement notification](https://www.meity.gov.in/static/uploads/2025/11/c56ceae6c383460ca69577428d36828b.pdf#page=2).
  Terms acceptance records a version and time. It verifies neither age nor parental consent.
  Supervision is a policy requirement. Device boards still have normal navigation and sharing controls.
  Review network requests on the signed-out path, including CDN logs, error reporting and
  third-party requests, before offering it to families.
- Confirm contracts, regions, transfers, retention, backup expiry, access controls and deletion
  with each provider listed at [/subprocessors](../apps/web/src/app/subprocessors/page.tsx).
  Check actual AWS and Supabase regions and CDN and support processing before approving Mumbai
  wording. Document the log and backup schedules, case retention and inactive guest cleanup.
  Route support, privacy, security, reports and grievances through `support@mentroo.com`.
  Monitor the whole inbox, including messages without a subject. Test receipt, replies,
  urgent alerts and escalation from an external address.
- [legal-config.json](../apps/web/src/lib/legal-config.json) contains only public brand
  information, dates and the support inbox. Keep personal details out of this file, tests
  and commit metadata. Before release approval, confirm with Indian counsel which operator
  and grievance officer disclosures apply. The current pages do not name a person. If a
  named officer is required, arrange and publish that disclosure before opening registration.
  See [Rule 3(2)](https://www.meity.gov.in/static/uploads/2026/03/0b576f2071694b52e4cd6bb1b6dfab1e.pdf#page=11).
  Confirm whether
  any address must be disclosed at collection or publicly, including under
  [Rule 5(3) of the 2011 IT rules](https://upload.indiacode.nic.in/showfile?actid=AC_CEN_45_76_00001_200021_1517807324077&filename=GSR313E_10511%281%29_0.pdf&type=rule#page=3).
  Record the decision privately. Revisit before facilitating bookings or payments.
  Review Terms,
  Privacy, Acceptable Use, Security, Subprocessors, Report Abuse and
  [Account and data deletion](../apps/web/src/app/delete-account/page.tsx) together. Archive each
  approved revision with its date. For material changes, update the displayed date and bump
  [AGREEMENT_VERSION](../packages/shared/src/constants.ts) for the approved terms so that QA
  assent cannot carry over. Notify users. A non-draft build still needs release sign-off.
- Protect the GitHub prod environment and restrict deployments to main. Add an independent
  reviewer where available. After policy approval, local verification, a successful main build
  and hosted QA when enabled, the release owner sets `LAUNCH_APPROVED_SHA` on prod to the full
  tested 40-character application commit. Keep public access restricted until hosted checks pass.
  Run the manual release workflow. Clear approval on withdrawal. The matching SHA check records
  an operator decision. It cannot verify a legal opinion, an inbox, or an infrastructure apply.

## Before enabling independent learner accounts or guest access

- Review [section 9 of the DPDP Act](https://www.meity.gov.in/static/uploads/2024/02/Digital-Personal-Data-Protection-Act-2023.pdf#page=8)
  and [Rules 10 and 12 and the Fourth Schedule](https://www.meity.gov.in/static/uploads/2025/11/53450e6e5dc0bfa85ebd78686cadad39.pdf).
  Check commencement dates and markets. Do not assume the education exceptions apply.
- Route families before collecting learner details, including guest names and email invites.
  Verify the parent or guardian, explain each purpose, record verifiable consent and support
  withdrawal and deletion. Minimise stored evidence and avoid retaining identity documents.
- Default to private boards. Enforce permissions in the API and collaboration service. Test
  direct invite URLs, QR codes, inherited collection access, uploads, public profiles and
  existing sessions after consent withdrawal. Disable behavioural tracking and targeted ads.
  Check analytics, support and error logs. Exercise reporting and urgent safety escalation.

## Handling reports and rights requests

Log receipt time in UTC, case ID, channel, minimal identifiers, owner, deadline and status.
Page the on-call lead immediately for harm, intimate material, children, legal orders or a
suspected incident. Never ask for copies of illegal material, OTPs, invite tokens or passwords.
Preserve necessary evidence in a restricted location. Use an authorised, audited process to
restrict content, unpublish, revoke access and notify affected parties where appropriate.
Test this workflow before launch. Send a decision and appeal route, record actions, and have
a different reviewer handle appeals where practical.

If the intermediary rules apply, map the category at intake. Under
[Rule 3(2)](https://mib.gov.in/sites/default/files/2026-05/it-rules-2021-2.pdf#page=11),
plan for acknowledgement within 24 hours and ordinary resolution within seven days.
Specified removal complaints have a 36-hour window. Qualifying intimate or impersonation
complaints require action within two hours. Confirm the current rules, orders, preservation
duties and any shorter deadlines with counsel. Set alerts well before each deadline.

For access, correction, withdrawal, nomination or deletion, verify control proportionately.
Handle guests and invitees without requiring account creation. Confirm scope, exclude other
people’s data, deliver any export privately and log disposition. Check account records, pending
invitations, memberships, pages, storage, processors, logs, holds and backups. Explain limitations
for other owners’ boards, clones and browser copies. Confirm cleanup retries succeeded.
Keep a restricted record of outstanding erasures through the recovery window. After a restore,
reapply erasures and revoked permissions before reconnecting users. Expire records on schedule.

## Incident response

1. Record when the incident was first noticed or reported. Page the security lead and legal
   contact immediately. Preserve relevant timestamps and evidence with access logging. Isolate
   affected services, revoke exposed access, rotate affected secrets and scope the impact.
2. For covered entities and Annexure I incidents, the
   [CERT-In directions](https://www.cert-in.org.in/PDF/CERT-In_Directions_70B_28.04.2022.pdf)
   specify reporting within six hours of notice. Use the designated point of contact and the
   current reporting channel. Send available facts on time and follow up as evidence develops.
   Separately assess notices to people, regulators and providers. Document every decision.
3. Verify time synchronisation, the CERT-In contact and secure retrieval of required ICT logs
   in India over a rolling 180 days. Production Terraform sets 180 days for API and collaboration
   CloudWatch logs only. Dev and QA default to 30 days. Check scope across environments and
   other systems including auth, database, edge, storage and admin activity. Arrange exports
   and retention where required before processing real data. Test retrieval and expiry.
4. Restore in isolation, verify integrity and permissions, apply outstanding erasures, monitor
   recovery, notify stakeholders and record remediation owners and due dates. Rehearse the
   timeline, including out-of-hours coverage, before public access.
