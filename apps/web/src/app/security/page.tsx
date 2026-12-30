import type { Metadata } from 'next';
import { LegalPage } from '@/components/landing/legal-page';
import { contactEmail, LEGAL } from '@/lib/legal';
export const metadata: Metadata = {
  title: 'Security',
  description: 'How to protect your account and report a security concern.',
  alternates: { canonical: '/security' },
};

export default function Page() {
  return (
    <LegalPage
      title="Security"
      intro="Protect your email account and treat invitation links and QR cards like keys to your work."
    >
      <section>
        <h2>Protect your boards</h2>
        <p>
          Start with restricted access. Invite named viewers where possible. If a link leaves your
          intended group, reset it and check named invitations and collection membership separately.
          Disable cloning if you do not want visitors to keep an editable copy. Anyone who can see a
          board may still capture it.
        </p>
      </section>
      <section>
        <h2>How the service works</h2>
        <p>
          The hosted service uses encrypted connections, server-side permission checks, private file
          storage and time-limited download links. Mentroo processes cloud content on its servers to
          provide collaboration and sharing. Cloud boards are not end-to-end encrypted. Device
          boards depend on your browser and device security. Export work you cannot afford to lose.
        </p>
      </section>
      <section>
        <h2>Report a security issue</h2>
        <p>
          Contact <a href={contactEmail('Security report')}>{LEGAL.support}</a> with the time,
          affected feature and a brief description. Do not include credentials, sign-in codes,
          private links, personal data or real user files. Ask us for a secure transfer method if
          needed. Please do not access other people’s data, disrupt service or publish sensitive
          information. We will assess the report and follow up as appropriate.
        </p>
      </section>
    </LegalPage>
  );
}
