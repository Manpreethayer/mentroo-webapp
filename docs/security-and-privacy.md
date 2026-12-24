# Security and privacy release runbook

## Private QA

Use the [deployment checklist](v1-launch-review.md) with synthetic accounts, boards and reports.
Restrict web, API, collaboration and storage access to the QA team at the hosting or network
layer. Verify from outside that the restrictions work, including direct URLs and WebSockets.
A draft banner and crawler directives do not restrict access. Do not open registration to the
public while these checks are pending.

1. Back up the QA database and verify recovery. Apply migrations through
   [0019](../packages/db/migrations/0019_agreements.sql) before starting the matching services.
   It adds an RLS-enabled acceptance table. Never backfill acceptance on behalf of existing users.
   Keep the release coordinated. An older client may need to reload to review terms. Preserve
   offline edits before reload. An older backend would omit enforcement.
2. Check all six public information pages and the report link on a published page on phone,
   desktop and Safari. Only a validated public handle should enter the report subject.
   Report links open the visitor’s email app. There is no automatic submission or case queue.
3. Test email codes and guest invitations with a live QA Turnstile pair. Verify blocked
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

- The draft assumes an India-based operator and an adults-only service. Have counsel confirm
  operator, governing terms, user locations, lawful purposes, applicable laws and commencement
  dates, intermediary classification, age safeguards and any additional disclosures or languages.
  Review the [DPDP Act](https://www.indiacode.nic.in/bitstream/123456789/22037/1/a2023-22.pdf)
  and [commencement notification](https://egazette.gov.in/WriteReadData/2025/267647.pdf).
  An age checkbox is self-declaration. Device-only use has a notice. Neither verifies age.
  Acceptance of terms is separate from any purpose-specific permission that may be necessary.
- Confirm contracts, regions, transfers, retention, backup expiry, access controls and deletion
  with each provider listed at [/subprocessors](../apps/web/src/app/subprocessors/page.tsx).
  Check actual AWS and Supabase regions and CDN and support processing before approving Mumbai
  wording. Document the log and backup schedules, case retention and inactive guest cleanup.
  Assign a person and a deputy to each queue. Test receipt, reply and escalation from outside.
- Complete [legal-config.json](../apps/web/src/lib/legal-config.json) with the actual operator,
  business address, grievance officer, working addresses and effective date. Review Terms,
  Privacy, Acceptable Use, Security, Subprocessors and Report Abuse together. Archive each
  approved revision with its date. Update the displayed date, set draft to false and bump
  [AGREEMENT_VERSION](../packages/shared/src/constants.ts) for the approved terms so that QA
  assent cannot carry over. Repeat for material changes and notify users.
- Promote that exact build through dev and QA again. Protect the GitHub prod environment with
  required reviewers. After hosted QA and legal approval, a release owner sets the prod
  environment variable `LAUNCH_APPROVED_SHA` to the full tested 40-character application commit.
  Run the manual release workflow. Clear approval on withdrawal. The matching SHA check records
  an operator decision. It cannot verify a legal opinion, an inbox, or an infrastructure apply.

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
