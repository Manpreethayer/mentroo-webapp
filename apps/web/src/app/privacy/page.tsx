import type { Metadata } from 'next';
import { LegalPage } from '@/components/landing/legal-page';
import { LEGAL } from '@/lib/legal';

export const metadata: Metadata = {
  title: 'Privacy',
  description: 'What Mentroo keeps, why, who helps us run it, and how to delete it.',
  alternates: { canonical: '/privacy' },
};

const mail = `mailto:${LEGAL.contact}`;

export default function Privacy() {
  return (
    <LegalPage
      title="Privacy"
      intro="Mentroo is where you draw, talk and read with other people, so what you put in it is personal. We keep as little as we can, use it only to run Mentroo, and never sell it or show you ads."
    >
      <section>
        <h2>On your device only</h2>
        <p>
          Boards and PDFs you make without an account are kept in your browser on this device. We
          never receive them. They stay there until you delete them, clear your browser’s data, or
          sign in and move them to your account.
        </p>
      </section>

      <section>
        <h2>What we keep when you use an account</h2>
        <ul>
          <li>Your email address, to send you sign-in codes, and the name you choose.</li>
          <li>Your boards, and the images and PDFs you add to them or to your library.</li>
          <li>Your highlights, bookmarks, notes and flashcards.</li>
          <li>
            Recordings, when the host of a board records a session: what was drawn, in order, and
            the call audio. Everyone on the board sees when recording starts.
          </li>
          <li>
            Basic technical details, such as your IP address and browser, to keep Mentroo secure and
            to stop abuse.
          </li>
        </ul>
      </section>

      <section>
        <h2>Guests</h2>
        <p>
          When you join someone’s board from a link, we keep the name you type for as long as you
          take part in that board. A board started by a guest without an account is deleted after 7
          days unless they sign in to keep it.
        </p>
      </section>

      <section>
        <h2>Calls</h2>
        <p>
          Your camera and microphone are only used while you’re on a call. Audio and video travel
          through our call provider to reach the other people on the board, and aren’t stored,
          unless the host records the session (audio only).
        </p>
      </section>

      <section>
        <h2>Who helps us run Mentroo</h2>
        <p>We share data only with the services Mentroo needs to work:</p>
        <ul>
          <li>Supabase: sign-in, our database and file storage.</li>
          <li>Cloudflare: connecting calls, and telling people from bots at sign-in.</li>
          <li>Our email provider: sending sign-in codes.</li>
          <li>Our hosting provider: running the website and servers.</li>
        </ul>
        <p>We don’t use advertising or third-party tracking.</p>
      </section>

      <section>
        <h2>Cookies and storage</h2>
        <p>
          We only store what Mentroo needs: keeping you signed in, your settings (such as the theme
          and where the call sits), and the boards and PDFs you keep on your device.
        </p>
      </section>

      <section>
        <h2>How long we keep it</h2>
        <ul>
          <li>Your account and boards: until you delete them.</li>
          <li>Deleted boards: you can restore them for a while, then they’re erased for good.</li>
          <li>
            Deleting your account erases your boards, files and recordings within minutes. You can
            do it any time from the menu in the app.
          </li>
        </ul>
      </section>

      <section>
        <h2>Your choices and rights</h2>
        <p>
          You can see, export and delete your data. Export any board as an image, back up what’s on
          your device from the menu, and delete your account from the menu. For anything else,
          including a copy of your data, write to <a href={mail}>{LEGAL.contact}</a>.
        </p>
      </section>

      <section>
        <h2>Children</h2>
        <p>
          If you’re under 16, please use Mentroo with the permission of a parent, guardian or your
          school.
        </p>
      </section>

      <section>
        <h2>Changes and contact</h2>
        <p>
          If we change this policy in a way that matters, we’ll tell you in the app or by email
          first. Questions: <a href={mail}>{LEGAL.contact}</a>.
        </p>
      </section>
    </LegalPage>
  );
}
