import { LIMITS } from '@mentroo/shared/constants';
import type { Metadata } from 'next';
import { LegalPage } from '@/components/landing/legal-page';
import { contactEmail, LEGAL } from '@/lib/legal';

export const metadata: Metadata = {
  title: 'Account and data deletion',
  description:
    'How to delete a Mentroo account, remove device boards or request help without signing in.',
  alternates: { canonical: '/delete-account' },
};

export default function Page() {
  return (
    <LegalPage
      title="Account and data deletion"
      intro="Deleting your account is permanent. If you only want to take your public page offline, unpublish it in My Page to keep your draft and username."
    >
      <section>
        <h2>Delete your account</h2>
        <p>
          Export any cloud drawings you want to keep first. The device backup covers boards saved in
          this browser only. You may lose unsynced changes when your account closes.
        </p>
        <ol className="mt-3 list-decimal pl-5 marker:font-medium">
          <li>
            Sign in and open <a href="/dashboard">your dashboard</a>.
          </li>
          <li>Open the sidebar if it is hidden. Select your name at the bottom.</li>
          <li>
            Choose <strong>Account settings</strong>, then <strong>Delete account</strong>.
          </li>
          <li>
            Type <strong>delete</strong> and select <strong>Delete account</strong> to confirm.
          </li>
        </ol>
      </section>
      <section>
        <h2>Request removal without signing in</h2>
        <p>
          If you cannot sign in, joined as a guest, received an invitation or only want specific
          data removed, email <a href={contactEmail('Account or data deletion')}>{LEGAL.support}</a>
          . Tell us what to remove and include just enough to locate it, such as your account email,
          public handle or board ID.
        </p>
        <p>
          We may ask you to confirm ownership. Do not send passwords, sign-in codes, private
          invitation links or identity documents.
        </p>
      </section>
      <section>
        <h2>Remove a single board</h2>
        <p>
          In <strong>My boards</strong>, open the board’s three-dot menu. For a cloud board you own,
          choose <strong>Delete</strong>. You can restore it from <strong>Deleted</strong> for{' '}
          {LIMITS.deletedBoardDays} days or delete it permanently there.
        </p>
        <p>
          For a board marked <strong>Device</strong>, choose <strong>Delete permanently</strong> and
          confirm. This skips recovery. Device boards stay in their original browser after account
          deletion. Remove them separately on each device and browser profile.
        </p>
      </section>
      <section>
        <h2>What happens after account deletion</h2>
        <ul>
          <li>
            Sign-in ends, your public page and draft are removed, and people lose access to the
            cloud boards and collections you own. Account deletion skips board recovery.
          </li>
          <li>
            Board files are queued for cleanup. Previously issued file links may work until they
            expire or the files are removed.
          </li>
          <li>
            Contributions to other people’s boards, independent copies, downloads and offline copies
            may remain. We cannot erase them remotely.
          </li>
          <li>
            A minimal account reference, security logs and backups may remain. Our{' '}
            <a href="/privacy#retention">Privacy Notice</a> explains what we retain and why.
          </li>
        </ul>
      </section>
    </LegalPage>
  );
}
