import type { Metadata } from 'next';
import { LegalPage } from '@/components/landing/legal-page';
import { LEGAL } from '@/lib/legal';

export const metadata: Metadata = {
  title: 'Terms',
  description: 'The rules for using Mentroo, in plain English.',
  alternates: { canonical: '/terms' },
};

const mail = `mailto:${LEGAL.contact}`;

export default function Terms() {
  return (
    <LegalPage
      title="Terms"
      intro="These terms are the agreement between you and Mentroo when you use it. We’ve kept them short and plain. By using Mentroo, you agree to them."
    >
      <section>
        <h2>Your account</h2>
        <p>
          You can use Mentroo on your device without an account. To share boards, call and record,
          you sign in with your email. Keep access to your email safe: anyone who can read it can
          sign in as you.
        </p>
      </section>

      <section>
        <h2>Your content is yours</h2>
        <p>
          You own what you draw, write, record and upload. You give us permission to store it, and
          to show and send it to the people you share it with, only so that Mentroo works. We don’t
          use it for anything else.
        </p>
      </section>

      <section>
        <h2>Using Mentroo fairly</h2>
        <p>Please don’t use Mentroo to:</p>
        <ul>
          <li>
            upload or share material you don’t have the right to share, such as a book you didn’t
            write and can’t share;
          </li>
          <li>
            record people without telling them, or where the law requires their consent and you
            don’t have it;
          </li>
          <li>harass, threaten or harm anyone, or share anything illegal;</li>
          <li>break, overload or get around the limits and security of Mentroo.</li>
        </ul>
        <p>
          If you host a board, you’re responsible for who you invite and for telling them when you
          record.
        </p>
      </section>

      <section>
        <h2>Copyright complaints</h2>
        <p>
          If you believe something on Mentroo infringes your copyright, write to{' '}
          <a href={mail}>{LEGAL.contact}</a> with what it is, where it is, and how you own the
          rights. We’ll look into it promptly and remove it if it infringes. We close the accounts
          of people who infringe repeatedly.
        </p>
      </section>

      <section>
        <h2>The service</h2>
        <p>
          We work hard to keep Mentroo running and your work safe, but we can’t promise it will
          always be available or free of mistakes. Mentroo is provided as it is. Keep copies of
          anything you can’t afford to lose: you can export boards and back up your device.
        </p>
        <p>
          As far as the law allows, we aren’t liable for indirect losses, or for losses caused by
          content other people share with you.
        </p>
      </section>

      <section>
        <h2>Ending</h2>
        <p>
          You can stop using Mentroo and delete your account at any time. We may suspend or close an
          account that breaks these terms, and will tell you why unless the law prevents it.
        </p>
      </section>

      <section>
        <h2>Changes and contact</h2>
        <p>
          If we change these terms in a way that matters, we’ll tell you before the change takes
          effect. Questions: <a href={mail}>{LEGAL.contact}</a>.
        </p>
      </section>
    </LegalPage>
  );
}
