import type { Metadata } from 'next';
import { LegalPage } from '@/components/landing/legal-page';

export const metadata: Metadata = {
  title: 'Terms of Service',
  description: 'Rules for using Mentroo, sharing work and managing an account.',
  alternates: { canonical: '/terms' },
};

export default function Page() {
  return (
    <LegalPage
      title="Terms of Service"
      intro="These terms apply when you use Mentroo to draw, collaborate or publish a page. Please read them together with our Acceptable Use Policy."
    >
      <section>
        <h2>Who can use Mentroo</h2>
        <p>
          You must be at least 18 and able to enter into this agreement. This includes using device
          boards and joining as a guest. If you represent an organisation, you must have permission
          to bind it. Do not create an account on behalf of a child or give someone else access to
          your sign-in codes.
        </p>
        <p>
          You can draw locally without an account. Signing in or joining as a guest requires
          accepting these terms and the <a href="/acceptable-use">Acceptable Use Policy</a>. Our{' '}
          <a href="/privacy">Privacy Notice</a> explains how we handle your data. If you disagree,
          stop using the service. You can still contact us or ask for your data to be deleted.
        </p>
      </section>
      <section>
        <h2>Your account and device</h2>
        <p>
          Protect your device and email. Anyone with access to your inbox may be able to sign in.
          Sign out on shared devices and tell us promptly about unexpected access. Device boards
          stay in that browser and can be seen by others using the same browser profile. Export
          important work before clearing browser data or changing devices.
        </p>
      </section>
      <section>
        <h2>Your work and our permission to use it</h2>
        <p>
          You keep the rights you have in your drawings, text, photos and other uploads. You must
          have the rights and permissions to use and share them, including any personal information
          you include.
        </p>
        <p>
          You give us a non-exclusive, worldwide, royalty-free licence to host, reproduce, format,
          transmit and display your work through our service providers as needed to operate, secure
          and deliver Mentroo. This includes preview images, collaboration, public pages and copies
          you authorise. This permission ends when we erase the work, except for lawful retention,
          backups and copies already authorised. Mentroo retains its rights in its software, design
          and branding.
        </p>
      </section>
      <section>
        <h2>Sharing, publishing and copies</h2>
        <p>
          Choose who can view or edit your boards. Anyone with a working public invite link or QR
          code may pass it on. Collection access covers boards added later. Resetting a link does
          not cancel direct email invitations or separate access through another share.
        </p>
        <p>
          Publishing My Page makes visible profile details and featured work public. People can save
          or redistribute what they see. Unpublishing cannot recall screenshots, downloaded files or
          search previews.
        </p>
        <p>
          Cloning is off by default. Enabling it allows eligible users to keep and edit an
          independent copy, including its images. They retain that copy if you disable cloning,
          unpublish or delete the original. Copying does not transfer ownership of someone else’s
          rights.
        </p>
      </section>
      <section>
        <h2>Links and acceptable use</h2>
        <p>
          Follow our <a href="/acceptable-use">usage rules</a>. We may retrieve public links to
          prepare previews. A preview is not an endorsement. Third-party services control their own
          content, charges and privacy practices. You can{' '}
          <a href="/report-abuse">report harmful content or copyright concerns</a>.
        </p>
      </section>
      <section>
        <h2>Availability and changes</h2>
        <p>
          Mentroo may change features and storage limits. We will give reasonable advance notice of
          material changes when possible. We will explain any paid offering separately and ask you
          to opt in before charging you. We may interrupt service for maintenance, security or legal
          reasons. Keep your own backups.
        </p>
      </section>
      <section>
        <h2>Suspension and leaving</h2>
        <p>
          We may restrict content, revoke access or close accounts for serious or repeated
          violations, including repeat copyright infringement, or to protect others or comply with
          law. We will explain the decision when permitted and safe. You can{' '}
          <a href="/report-abuse">ask for review</a>. You can stop using Mentroo or delete your
          account in account settings. Our privacy notice explains what happens to copies and
          backups.
        </p>
      </section>
      <section>
        <h2>Liability and disputes</h2>
        <p>
          To the extent permitted by law, we provide Mentroo as available without a guarantee of
          uninterrupted or error-free service. We exclude liability for indirect or consequential
          loss and for third-party content to the extent the law allows. Nothing here limits
          non-waivable consumer rights or liability that cannot legally be excluded.
        </p>
        <p>
          Please contact us first if something goes wrong. Indian law governs these terms, subject
          to mandatory protections in your jurisdiction. You may bring a dispute before a court or
          consumer forum with jurisdiction. If one provision is unenforceable, the rest still apply.
        </p>
      </section>
      <section>
        <h2>Updates</h2>
        <p>
          We will give notice of material changes in the app or by email and request fresh
          acceptance for an updated agreement before continued cloud use. You may decline and
          request deletion.
        </p>
      </section>
    </LegalPage>
  );
}
