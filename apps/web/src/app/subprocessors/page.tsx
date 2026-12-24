import type { Metadata } from 'next';
import { LegalPage } from '@/components/landing/legal-page';

export const metadata: Metadata = {
  title: 'Subprocessors',
  description: 'Providers that help us operate Mentroo and what they process.',
  alternates: { canonical: '/subprocessors' },
};

export default function Page() {
  return (
    <LegalPage
      title="Subprocessors"
      intro="This list describes the hosted V1 configuration. A provider receives data only when its service is used."
    >
      <section>
        <h2>Hosting and storage</h2>
        <ul>
          <li>
            <strong>AWS</strong> runs the API, collaboration servers, private S3 file storage,
            Valkey cache and operational logs. Data can include board content, uploaded files,
            access records and connection details.
          </li>
          <li>
            <strong>Supabase</strong> provides sign-in and PostgreSQL. It processes account and
            guest identifiers, email addresses, drafts, boards, access settings and daily activity
            totals.
          </li>
          <li>
            <strong>Vercel</strong> hosts the website, renders public profiles and delivers assets.
            It processes page requests, public content and network information.
          </li>
        </ul>
      </section>
      <section>
        <h2>Email and protection</h2>
        <ul>
          <li>
            <strong>Twilio SendGrid</strong> delivers verification codes and invitations using
            recipient addresses, email content and delivery information.
          </li>
          <li>
            <strong>Cloudflare</strong> provides DNS and, where enabled, Turnstile bot checks using
            connection and browser signals.
          </li>
          <li>
            <strong>Sentry</strong> receives filtered technical error reports when enabled,
            including application versions and diagnostic information.
          </li>
        </ul>
      </section>
      <section>
        <h2>Location and requests</h2>
        <p>
          Primary application servers and the database are configured for Mumbai. Delivery, support
          and diagnostic processing can involve other countries. Contact us about a provider or a
          data request using the details below. External sites you visit from a public profile
          operate under their own policies.
        </p>
      </section>
    </LegalPage>
  );
}
