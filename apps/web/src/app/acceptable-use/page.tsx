import type { Metadata } from 'next';
import { LegalPage } from '@/components/landing/legal-page';

export const metadata: Metadata = {
  title: 'Acceptable Use Policy',
  description: 'What you can share and how Mentroo responds to abuse.',
  alternates: { canonical: '/acceptable-use' },
};

export default function Page() {
  return (
    <LegalPage
      title="Acceptable Use Policy"
      intro="These rules apply to drawings, invitations, links, profiles and all other uses of Mentroo."
    >
      <section>
        <h2>Share responsibly</h2>
        <p>
          Share only material you have permission to use. Respect other people’s privacy,
          intellectual property and choices about collaboration. Use accurate identities and
          descriptions. Get permission before sharing personal information, confidential work or
          private conversations.
        </p>
      </section>
      <section>
        <h2>Mentoring and professional claims</h2>
        <p>
          Describe your experience and qualifications accurately. Do not invent credentials,
          testimonials or affiliations, or present yourself as verified by Mentroo.
        </p>
        <p>
          Do not offer fake mentoring sessions, hide fees or use false promises of a job, admission
          or exam results to obtain money or personal information. These rules also apply when you
          use a Mentroo profile, board or invitation to direct people elsewhere.
        </p>
      </section>
      <section>
        <h2>Prohibited activity</h2>
        <ul>
          <li>
            Do not post child sexual abuse material, exploit minors, share intimate content without
            permission or use manipulated media to deceive or harm people.
          </li>
          <li>
            Do not harass, threaten, discriminate, incite violence or reveal someone’s private
            details.
          </li>
          <li>
            Do not impersonate others, mislead visitors about link destinations, run scams or
            collect credentials.
          </li>
          <li>
            Do not send spam, distribute malicious files, evade access controls, disrupt the service
            or automate abusive requests.
          </li>
          <li>Do not violate applicable law or infringe copyright, trademarks or other rights.</li>
        </ul>
      </section>
      <section>
        <h2>Reporting and enforcement</h2>
        <p>
          <a href="/report-abuse">Report a concern</a> with the public address and a brief
          explanation. We may restrict distribution, remove material or suspend or terminate
          accounts. We consider severity, urgency, context and previous incidents. You can ask for a
          review and provide additional information.
        </p>
      </section>
    </LegalPage>
  );
}
