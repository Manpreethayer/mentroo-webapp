'use client';

import {
  ArrowRight,
  Check,
  ChevronDown,
  Eye,
  ImageDown,
  Lock,
  MousePointerClick,
  PenLine,
  Pointer,
  ShieldCheck,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type ReactNode, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useCaptcha } from '@/components/captcha';
import {
  CallVisual,
  JoinVisual,
  PresentVisual,
  ReplayVisual,
} from '@/components/landing/feature-visuals';
import { HeroBoard } from '@/components/landing/hero-board';
import { UsesMarquee } from '@/components/landing/uses-marquee';
import { Logo } from '@/components/logo';
import { ThemeToggle } from '@/components/theme-toggle';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';

const FEATURES = [
  {
    id: 'call',
    eyebrow: 'The call',
    title: 'Talk on the board',
    body: 'Video and voice sit right next to the drawing, so nobody has to share a screen or switch tabs. You can see who’s talking, and mute anyone who forgot to.',
    points: [
      'Up to six cameras on screen at once, the host’s first',
      'Mute one person or everyone',
    ],
    visual: <CallVisual />,
  },
  {
    id: 'replay',
    eyebrow: 'Recording',
    title: 'Watch it again later',
    body: 'Press Record and Mentroo keeps everything as it happens. Later you can scrub through it and watch the board fill in while you hear what was said.',
    points: ['Strokes and voices stay in sync', 'All of a board’s recordings in one list'],
    visual: <ReplayVisual />,
  },
  {
    id: 'present',
    eyebrow: 'Present',
    title: 'Present from the board',
    body: 'Draw a frame around each part, press Present, and everyone follows along one frame at a time, sized to their screen. Anyone can wander off and click Follow to catch up.',
    points: ['Frames are your slides', 'Latecomers start on the current slide'],
    visual: <PresentVisual />,
  },
  {
    id: 'join',
    eyebrow: 'Joining',
    title: 'Send a link, that’s it',
    body: 'People open the link, type their name, and they’re on the board. No account, nothing to install. You decide whether they can draw or just watch.',
    points: ['Reset the link whenever you like', 'Switch the board to view-only'],
    visual: <JoinVisual />,
  },
];

const EXTRAS = [
  {
    icon: Pointer,
    title: 'Laser pointer',
    body: 'Point at something and everyone sees the trail.',
  },
  { icon: Eye, title: 'Follow anyone', body: 'Click someone’s name to see what they see.' },
  {
    icon: MousePointerClick,
    title: 'Live cursors',
    body: 'See where everyone is and what they’ve selected.',
  },
  { icon: PenLine, title: 'Pen and touch', body: 'Draw with a stylus or your finger.' },
  { icon: Lock, title: 'Private boards', body: 'Only people with your link can get in.' },
  { icon: ImageDown, title: 'Export', body: 'Save the board as a PNG or SVG.' },
];

const STEPS = [
  { n: '1', title: 'Start a board', body: 'One click, no account.' },
  { n: '2', title: 'Share the link', body: 'Send it to one person or a whole group.' },
  { n: '3', title: 'Talk and draw', body: 'Record it if you want to watch it later.' },
];

const FAQ = [
  {
    q: 'Do the people I invite need an account?',
    a: 'No. They open your link and type a name. You only need an account to keep boards and watch recordings, and you can start a board without one.',
  },
  {
    q: 'What happens to a board if I don’t sign up?',
    a: 'Boards started without an account are kept for 7 days, and a recording can run for up to an hour. Sign in at any point and the board, with its recordings, becomes yours.',
  },
  {
    q: 'What does a recording include?',
    a: 'Everything drawn, in the order it happened, with the call audio in sync. The audio is recorded in the host’s browser while they’re on the call.',
  },
  {
    q: 'How many people can join?',
    a: 'You can invite a group. Everyone hears everyone, and each person sees up to six cameras at a time (the host’s first), which keeps the call light.',
  },
  {
    q: 'Do I need to install anything?',
    a: 'No. Mentroo runs in the browser. Allow the camera and microphone when you join the call.',
  },
  {
    q: 'Who can see my boards?',
    a: 'Only people you share the invite link with. You can reset the link to shut out old copies, remove anyone, and make the board view-only.',
  },
];

export default function Landing() {
  const router = useRouter();
  const { widget, getToken } = useCaptcha();
  const [starting, setStarting] = useState(false);
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    // First-time visitors have no session to look up, so they never download the sign-in code
    // until they start.
    if (!Object.keys(localStorage).some((k) => /^sb-.*-auth-token$/.test(k))) return;
    void import('@/lib/supabase')
      .then(({ supabase }) => supabase().auth.getSession())
      .then(({ data }) => setSignedIn(Boolean(data.session && !data.session.user.is_anonymous)));
  }, []);

  async function start() {
    setStarting(true);
    try {
      const [{ ensureGuestSession }, { api }] = await Promise.all([
        import('@/lib/supabase'),
        import('@/lib/api'),
      ]);
      await ensureGuestSession(await getToken());
      const board = await api.quickBoard();
      router.push(`/b/${board.id}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not start a board.');
      setStarting(false);
    }
  }

  const startButton = (className?: string) => (
    <Button
      size="lg"
      className={cn('h-11 px-5 text-base', className)}
      onClick={start}
      disabled={starting}
    >
      {starting ? <Spinner /> : <PenLine />}
      Start a board, free
    </Button>
  );

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-30 border-b border-transparent bg-background/80 backdrop-blur supports-[backdrop-filter]:bg-background/60">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-4">
          <Logo />
          <nav className="hidden items-center gap-6 text-muted-foreground text-sm md:flex">
            <a href="#features" className="hover:text-foreground">
              Features
            </a>
            <a href="#how" className="hover:text-foreground">
              How it works
            </a>
            <a href="#faq" className="hover:text-foreground">
              FAQ
            </a>
          </nav>
          <div className="flex items-center gap-1">
            <ThemeToggle />
            {signedIn ? (
              <Button variant="outline" asChild>
                <Link href="/dashboard">My boards</Link>
              </Button>
            ) : (
              <Button variant="ghost" asChild>
                <Link href="/login">Sign in</Link>
              </Button>
            )}
          </div>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="relative isolate overflow-hidden">
          <div
            aria-hidden
            className="-z-10 absolute inset-0 [background-image:radial-gradient(var(--border)_1.5px,transparent_1.5px)] [background-size:22px_22px] [mask-image:radial-gradient(ellipse_at_top,black_25%,transparent_70%)]"
          />
          <div className="mx-auto max-w-6xl px-6 pt-14 pb-10 text-center sm:pt-20">
            <p className="mx-auto mb-6 inline-flex items-center gap-2 rounded-full border bg-card px-3 py-1 text-muted-foreground text-sm shadow-xs">
              <span className="size-2 rounded-full bg-brand" /> Whiteboard, call and recording in
              one
            </p>
            <h1 className="mx-auto max-w-4xl text-balance font-heading font-medium text-4xl tracking-tight sm:text-6xl">
              The whiteboard with the{' '}
              {/* Light: a lime highlighter stroke behind ink words. Dark: the words in lime (ink there
                  would vanish above the stroke). */}
              <span className="relative isolate whitespace-nowrap px-1 text-brand-fill-foreground dark:px-0 dark:text-brand">
                call built in
                <svg
                  aria-hidden
                  viewBox="0 0 300 40"
                  preserveAspectRatio="none"
                  className="-z-10 absolute inset-x-0 bottom-[0.06em] h-[0.62em] w-full text-brand-fill dark:hidden"
                >
                  <path
                    d="M6 24c70-7 200-9 288-3"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="30"
                    strokeLinecap="round"
                  />
                </svg>
              </span>
              .
            </h1>
            <p className="mx-auto mt-8 max-w-2xl text-balance text-lg text-muted-foreground">
              Draw and talk with one person or a whole group. Record it and watch it back later, the
              board filling in as you hear what was said.
            </p>
            <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
              {startButton()}
              {!signedIn && (
                <Button size="lg" variant="outline" className="h-11 px-5 text-base" asChild>
                  <Link href="/login">
                    Create an account <ArrowRight />
                  </Link>
                </Button>
              )}
            </div>
            <p className="mt-4 text-muted-foreground text-sm">
              Free to try. No sign-up, and the people you invite never need an account.
            </p>
            {widget}
          </div>
          <div className="mx-auto max-w-5xl px-4 pb-16 sm:px-6">
            <HeroBoard />
          </div>
        </section>

        {/* Who it's for */}
        <section className="border-y bg-card/50 py-12">
          <p className="mb-8 text-center font-medium text-muted-foreground text-sm">
            Made for anyone who explains things out loud
          </p>
          <UsesMarquee />
        </section>

        {/* Features */}
        <section id="features" className="mx-auto max-w-6xl scroll-mt-20 space-y-24 px-6 py-24">
          {FEATURES.map((f, i) => (
            <div key={f.id} className="grid items-center gap-10 md:grid-cols-2 md:gap-16">
              <div className={cn(i % 2 === 1 && 'md:order-2')}>
                <p className="font-medium text-brand text-sm">{f.eyebrow}</p>
                <h2 className="mt-2 text-balance font-heading font-medium text-3xl tracking-tight sm:text-4xl">
                  {f.title}
                </h2>
                <p className="mt-4 text-lg text-muted-foreground">{f.body}</p>
                <ul className="mt-6 space-y-2">
                  {f.points.map((p) => (
                    <li key={p} className="flex items-start gap-2">
                      <Check className="mt-0.5 size-5 shrink-0 text-brand" />
                      <span>{p}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className={cn(i % 2 === 1 && 'md:order-1')}>{f.visual}</div>
            </div>
          ))}
        </section>

        {/* Extras */}
        <section className="border-y bg-card/50">
          <div className="mx-auto max-w-6xl px-6 py-20">
            <h2 className="text-center font-heading font-medium text-3xl tracking-tight">
              Little things that help
            </h2>
            <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {EXTRAS.map(({ icon: Icon, title, body }) => (
                <div key={title} className="flex gap-4 rounded-xl border bg-background p-5">
                  <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-secondary-foreground">
                    <Icon className="size-5" />
                  </span>
                  <div>
                    <p className="font-medium">{title}</p>
                    <p className="mt-1 text-muted-foreground text-sm">{body}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* How it works */}
        <section id="how" className="mx-auto max-w-6xl scroll-mt-20 px-6 py-24">
          <h2 className="text-center font-heading font-medium text-3xl tracking-tight sm:text-4xl">
            How it works
          </h2>
          <ol className="mt-14 grid gap-8 md:grid-cols-3">
            {STEPS.map((s) => (
              <li key={s.n} className="relative text-center">
                <span className="font-hand mx-auto flex size-14 items-center justify-center rounded-full border-2 border-foreground text-2xl">
                  {s.n}
                </span>
                <p className="mt-5 font-semibold text-lg">{s.title}</p>
                <p className="mt-1 text-muted-foreground">{s.body}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* FAQ */}
        <section id="faq" className="border-t bg-card/50">
          <div className="mx-auto max-w-3xl scroll-mt-20 px-6 py-24">
            <h2 className="text-center font-heading font-medium text-3xl tracking-tight sm:text-4xl">
              Questions
            </h2>
            <div className="mt-10 divide-y rounded-xl border bg-background">
              {FAQ.map((f) => (
                <Faq key={f.q} q={f.q}>
                  {f.a}
                </Faq>
              ))}
            </div>
          </div>
        </section>

        {/* Final call to action */}
        <section className="px-6 py-24">
          <div className="relative mx-auto max-w-5xl overflow-hidden rounded-3xl bg-primary px-6 py-16 text-center text-primary-foreground">
            <div
              aria-hidden
              className="absolute inset-0 opacity-20 [background-image:radial-gradient(currentColor_1.2px,transparent_1.2px)] [background-size:20px_20px]"
            />
            <div className="relative">
              <h2 className="text-balance font-heading font-medium text-3xl tracking-tight sm:text-4xl">
                Start a board in one click
              </h2>
              <p className="mx-auto mt-4 max-w-xl text-primary-foreground/80">
                It’s free and there’s nothing to sign up for. Send the link and start talking.
              </p>
              <div className="mt-8 flex justify-center">
                {startButton('bg-background text-foreground hover:bg-background/90')}
              </div>
              <p className="mt-4 inline-flex items-center gap-1.5 text-primary-foreground/80 text-sm">
                <ShieldCheck className="size-4" /> Private by default: only people with your link
                get in.
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-6 py-8 text-muted-foreground text-sm sm:flex-row">
          <div className="flex items-center gap-3">
            <Logo />
            <span>© {new Date().getFullYear()}</span>
          </div>
          <nav className="flex items-center gap-5">
            <a href="#features" className="hover:text-foreground">
              Features
            </a>
            <a href="#faq" className="hover:text-foreground">
              FAQ
            </a>
            <Link href="/login" className="hover:text-foreground">
              Sign in
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}

function Faq({ q, children }: { q: string; children: ReactNode }) {
  return (
    <details className="group px-5 py-4 [&_summary::-webkit-details-marker]:hidden">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium">
        {q}
        <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <p className="mt-3 text-muted-foreground">{children}</p>
    </details>
  );
}
