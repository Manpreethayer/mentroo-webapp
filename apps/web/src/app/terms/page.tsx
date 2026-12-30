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
        <h2>What Mentroo provides</h2>
        <p>
          Mentroo provides the tools to create boards, organise collections and publish personal
          pages. People who use these tools choose what to teach, share or offer. They are
          responsible for their own advice, materials and claims.
        </p>
        <p>
          Profile owners supply their own job titles, qualifications, experience and affiliations.
          Mentroo does not verify these credentials or endorse a mentor by hosting a page. Check
          important claims with the relevant organisation before relying on them.
        </p>
      </section>
      <section>
        <h2>Who can use Mentroo</h2>
        <p>
          Younger learners can draw on device boards under the supervision of a parent or legal
          guardian who agrees to these terms. Stay signed out and keep their work in the browser. Do
          not upload, share or publish a child’s personal information.
        </p>
        <p>
          An adult who can enter into this agreement must manage sign-in, guest sessions, sharing
          and publishing. Children cannot operate their own accounts or join shared sessions
          independently. If you represent an organisation, you must have permission to bind it. Keep
          sign-in codes private.
        </p>
        <p>
          Signing in or joining as a guest requires accepting these terms and the{' '}
          <a href="/acceptable-use">Acceptable Use Policy</a>. Our{' '}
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
        <h2>External links and services</h2>
        <p>
          If you share a link, describe its destination accurately. We may retrieve public links to
          prepare previews. A preview does not mean we have checked or endorsed the service.
        </p>
        <p>
          If you follow a link to arrange mentoring elsewhere, you deal directly with the provider.
          The provider handles delivery, charges, cancellations and refunds. Check their terms and
          privacy practices before paying or sharing personal information.
        </p>
        <p>
          Follow our <a href="/acceptable-use">usage rules</a>. You can{' '}
          <a href="/report-abuse">report a misleading profile, unsafe link or copyright concern</a>{' '}
          even if you do not have a Mentroo account.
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
          account in Account settings. See <a href="/delete-account">Account and data deletion</a>{' '}
          for instructions and details about copies and backups.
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
