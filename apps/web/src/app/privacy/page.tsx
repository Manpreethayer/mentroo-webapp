import { LIMITS } from '@mentroo/shared/constants';
import type { Metadata } from 'next';
import { LegalPage } from '@/components/landing/legal-page';
import { StartButton } from '@/components/landing/start-button';
import { contactEmail, LEGAL } from '@/lib/legal';
export const metadata: Metadata = {
  title: 'Privacy Notice',
  description: 'How Mentroo handles local work, accounts, public pages and deletion.',
  alternates: { canonical: '/privacy' },
};

export default function Page() {
  return (
    <LegalPage
      title="Privacy Notice"
      intro="You choose what stays in your browser, what you share with others and what you publish publicly. We do not sell your information or use it for targeted advertising."
    >
      <section>
        <h2>Local drawings and browser storage</h2>
        <p>
          Device boards and collections live in this browser unless you move them to your account.
          Anyone with access to the same browser profile may see them. Clearing site data can remove
          them permanently. We use browser storage for settings, sign-in sessions, offline app files
          and local copies of account boards, including edits waiting to sync. Back up your work
          before clearing storage. Accessing the site still generates ordinary network requests.
        </p>
      </section>
      <section id="younger-learners" className="scroll-mt-24">
        <h2>Younger learners</h2>
        <p>
          If you’re a parent or guardian, review the <a href="/terms">Terms</a>, sign out and draw
          together on a device board. Keep names, photos and other identifying details out of the
          drawing. Anyone using this browser profile can open it.
        </p>
        <StartButton className="mt-4">Draw on this device</StartButton>
        <p>
          No account is needed. The drawing stays in this browser unless someone moves it to an
          account or exports it. Loading the site still sends technical information such as an IP
          address to our service providers.
        </p>
        <p>
          Adults must manage accounts and guest sessions. We do not verify age or parental consent.
          To report a concern or request removal of a child’s information,{' '}
          <a href={contactEmail('Child privacy request')}>contact us</a> without sending identity
          documents or copies of sensitive material.
        </p>
      </section>
      <section>
        <h2>Accounts and guests</h2>
        <p>
          We use your email for sign-in codes and invitations. We keep your account or guest
          identifier, display name, memberships, last-opened information and sharing preferences to
          provide access and show recent boards. We record the accepted agreement version and time
          against your identifier.
        </p>
      </section>
      <section>
        <h2>Boards, invitations and collaboration</h2>
        <p>
          We store cloud drawings, images, previews, collections and editing data. We use them to
          synchronise work, recover changes and enforce permissions. Participants can see other
          active participants’ names, cursors and contributions. A host can see who has access.
          Guest access creates a guest profile and membership records.
        </p>
        <p>
          An invitation stores the recipient’s email address and role, sends an email and can grant
          access when the recipient signs in. Invite links and QR codes can be forwarded. Collection
          access can include future boards. Named invitations and independent shares may survive a
          link reset.
        </p>
        <p>
          Cloning is off by default. When enabled, authorised people can keep independent copies.
          Disabling it or deleting the original leaves existing copies intact. Edits you contributed
          to someone else’s board may remain with that board.
        </p>
      </section>
      <section>
        <h2>My Page and link previews</h2>
        <p>
          We store your private draft separately. Publishing makes your chosen profile details,
          photo, links, location and featured work visible to anyone. Updates to featured drawings
          can be visible immediately. Publishing a collection includes its then-featured boards. New
          boards are excluded until you publish again.
        </p>
        <p>
          Adding a rich link may send its address, including query parameters, to the linked site
          and fetch its image from a third party. Use public links only. Select Compact or Classic
          before entering an address to skip the lookup. We store optimised thumbnails.
        </p>
        <p>
          When you follow an external link, the destination can receive your IP address and browser
          details. If you fill out a form or contact a mentor there, the provider handles the
          information you give them under their own privacy policy. To remove information you
          submitted there, contact that provider directly.
        </p>
        <p>
          Unpublishing removes the public page and keeps your draft and username. Previously issued
          public page image links may work for up to five more minutes. Separate invites remain
          valid. Search engines, social platforms and visitors may retain copies.
        </p>
      </section>
      <section>
        <h2>Visitors, security and diagnostics</h2>
        <p>
          My Page counts views, link clicks and featured work opens by day and destination. Only the
          owner sees the totals in Insights. We do not attach visitor identifiers to these counts or
          set tracking cookies for them. We process IP addresses separately for abuse prevention and
          rate limiting.
        </p>
        <p>
          We use technical details such as browser information, request times, IP addresses and
          diagnostic errors to secure the service, limit bots and investigate failures. We may
          process reports and related correspondence to resolve complaints and meet legal duties.
        </p>
      </section>
      <section>
        <h2>Who processes information</h2>
        <p>
          Our <a href="/subprocessors">provider list</a> explains who helps run the service. We may
          disclose information when legally required or necessary to address abuse and protect
          people. Our main hosting region is Mumbai. Delivery networks, support teams and providers
          may process data in other countries, subject to applicable safeguards. We use information
          to provide requested services, protect users and comply with the law. Where consent is
          required, we will seek it for the relevant purpose.
        </p>
      </section>
      <section>
        <h2 id="retention" className="scroll-mt-24">
          Retention and deletion
        </h2>
        <p>
          Account data, drafts, guest records, invitations and memberships are kept while needed for
          access or until removed. You may ask us to remove guest or invitation information even
          without signing in. Insights cover a rolling 30-day period. Older totals are queued for
          cleanup.
        </p>
        <p>
          Ordinarily you can restore deleted account boards for {LIMITS.deletedBoardDays} days.
          Permanent deletion skips recovery. After successful account deletion, sign-in and access
          to your own boards end, public pages are removed and board files enter a cleanup queue.
          Cleanup runs in batches and retries failures. A minimal profile identifier, creation time
          and a deleted-user label can remain for references.
        </p>
        <p>
          Previously issued private file links can remain usable until expiry or file removal.
          Deletion cannot remotely wipe offline browsers, independent copies or exports. Database
          backups expire on the configured backup cycle. We limit access to backups and use them for
          recovery. Security logs are retained separately for incident response and applicable legal
          obligations, including 180 days where required. Legal holds or unresolved disputes may
          require longer retention.
        </p>
      </section>
      <section>
        <h2>Your choices and rights</h2>
        <p>
          You can change your profile, unpublish your page, revoke sharing, export drawings or back
          up device boards. Learn how to{' '}
          <a href="/delete-account">delete your account or request data removal</a>. For access, a
          copy, correction, erasure, withdrawal of consent, nomination or a grievance, email{' '}
          <a href={contactEmail('Privacy request')}>{LEGAL.support}</a>. Describe your request and
          the relevant account or public handle. We may ask you to verify your identity. Never send
          sign-in codes. Withdrawal may prevent us from providing a feature and does not affect
          processing already lawfully completed.
        </p>
        <p>
          We will respond within applicable time limits. If dissatisfied, you may escalate to the
          grievance contact below and to a competent regulator or authority where available. We will
          notify affected people of breaches as required by law and announce material policy updates
          in the app or by email.
        </p>
      </section>
    </LegalPage>
  );
}
