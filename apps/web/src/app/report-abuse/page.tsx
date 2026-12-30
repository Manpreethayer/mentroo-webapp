import { PageHandle } from '@mentroo/shared';
import type { Metadata } from 'next';
import { LegalPage } from '@/components/landing/legal-page';
import { contactEmail, LEGAL } from '@/lib/legal';
export const metadata: Metadata = {
  title: 'Report abuse',
  description: 'Report a page, link, copyright concern or appeal without signing in.',
  alternates: { canonical: '/report-abuse' },
};

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ profile?: string | string[] }>;
}) {
  const parsed = PageHandle.safeParse((await searchParams).profile);
  const handle = parsed.success ? parsed.data : null;
  const subject = handle ? `Report public page @${handle}` : 'Report a concern';
  const mailto = contactEmail(subject);
  return (
    <LegalPage
      title="Report abuse"
      intro="You do not need an account. Use the email link below or copy the address into your email app. If someone is in immediate danger, contact local emergency services."
    >
      <section>
        <h2>Send a report</h2>
        {handle && (
          <p className="break-all">
            Reporting <strong>@{handle}</strong>
          </p>
        )}
        <p>
          Describe the issue, where it happened, the approximate time and how to reach you. For a
          suspected mentoring scam or false qualification, tell us which claim concerns you. Include
          a public page address or board ID. Remove invitation tokens and private query details. Do
          not attach intimate material, illegal content, identity documents, passwords or sign-in
          codes.
        </p>
        <p>
          <a href={mailto} className="inline-flex min-h-11 items-center break-all">
            Email {LEGAL.support}
          </a>
        </p>
        <p>The link opens your email app. Nothing is sent until you send the message.</p>
      </section>
      <section>
        <h2>Copyright, privacy and urgent concerns</h2>
        <p>
          For copyright complaints, identify the original work, your authority to act and the
          location of the disputed material. Confirm that the information is accurate and you
          believe the use is unauthorised. Clearly mark urgent reports involving children, intimate
          content or imminent harm. For account or data requests, use our{' '}
          <a href="/privacy">privacy contact</a>.
        </p>
      </section>
      <section>
        <h2>What happens next</h2>
        <p>
          We review reports, prioritise urgent harm, and may request more context, restrict access
          or remove material. We handle complaints within applicable legal deadlines. To appeal,
          reply with the decision reference and explain why you believe the decision was incorrect.
          You may also send a grievance using the link below or seek any available statutory remedy.
        </p>
      </section>
    </LegalPage>
  );
}
