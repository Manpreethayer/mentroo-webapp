'use client';

import { FEATURES as release } from '@mentroo/shared/constants';
import {
  ArrowRight,
  BookOpen,
  Check,
  Download,
  Eye,
  ImageDown,
  Layers,
  Link2,
  type LucideIcon,
  Minus,
  MousePointerClick,
  PenLine,
  Play,
  Plus,
  Pointer,
  Presentation,
  ShieldCheck,
  Video,
} from 'lucide-react';
import Link from 'next/link';
import type { CSSProperties, ReactNode, PointerEvent as ReactPointerEvent } from 'react';
import { Button } from '@/components/ui/button';
import { AUDIENCES, type FeatureId } from '@/lib/audiences';
import { cn } from '@/lib/utils';
import {
  CallVisual,
  FlashcardVisual,
  JoinVisual,
  OfflineVisual,
  PresentVisual,
  ReadVisual,
  ReplayVisual,
  ShareVisual,
  Stage,
} from './feature-visuals';
import { StartButton } from './start-button';
import { useSignedIn } from './use-signed-in';

export const delay = (s: number) => ({ '--d': `${s}s` }) as CSSProperties;

/** Words in a headline drawn over with the lime marker (light), or written in lime (dark). */
export function Marker({ children }: { children: ReactNode }) {
  return (
    <span className="relative isolate whitespace-nowrap px-1 text-brand-fill-foreground dark:px-0 dark:text-brand">
      {children}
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
  );
}

/** A headline with `highlight` (a phrase inside it) under the marker. */
export function MarkedHeadline({ text, highlight }: { text: string; highlight: string }) {
  const at = text.indexOf(highlight);
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <Marker>{highlight}</Marker>
      {text.slice(at + highlight.length)}
    </>
  );
}

export function SectionHeading({ title, body }: { title: string; body?: string }) {
  return (
    <div className="reveal mx-auto max-w-2xl text-center">
      <h2 className="text-balance font-heading font-medium text-4xl tracking-tight sm:text-5xl">
        {title}
      </h2>
      {body && <p className="mt-5 text-balance text-lg text-muted-foreground">{body}</p>}
    </div>
  );
}

/* ------------------------------------------------------------------ deep dives */

interface Feature {
  icon: LucideIcon;
  eyebrow: string;
  title: string;
  body: string;
  points: string[];
  visual: ReactNode;
}

export const FEATURES: Record<FeatureId, Feature> = {
  start: {
    icon: PenLine,
    eyebrow: 'Start',
    title: 'Ready before you are',
    body: 'Start a board or add the PDF you’ll go through, in one click. No account and nothing to install: it’s kept privately on your device, and it works offline.',
    points: ['No sign-up to begin', 'Boards and PDFs open without internet', 'Sign in to share it'],
    visual: (
      <Stage>
        <OfflineVisual />
      </Stage>
    ),
  },
  call: {
    icon: Video,
    eyebrow: 'The call',
    title: 'Talk right on the board',
    body: 'Video and voice sit next to the drawing, so nobody shares a screen or switches tabs. You can see who’s talking, and mute anyone who forgot to.',
    points: ['Up to six cameras on screen, the host’s first', 'Mute one person or everyone'],
    visual: <CallVisual />,
  },
  present: {
    icon: Presentation,
    eyebrow: 'Present',
    title: 'Your board is the slide deck',
    body: 'Draw a frame around each part and press Present. Everyone follows along one frame at a time, sized to their screen, and can wander off and click Follow to catch up.',
    points: ['Frames become your slides', 'Latecomers join on the current slide'],
    visual: <PresentVisual />,
  },
  read: {
    icon: BookOpen,
    eyebrow: 'Read together',
    title: 'Open a PDF with your group',
    body: 'Add a PDF to your library and read it together on the call. Point with the laser and highlight what matters, while your own notes stay with you.',
    points: [
      'Everyone on the same page, or Follow the host',
      'Shared highlights and bookmarks',
      'Private notes, just for you',
    ],
    visual: <ReadVisual />,
  },
  replay: {
    icon: Play,
    eyebrow: 'Recording',
    title: 'Watch it back, stroke by stroke',
    body: 'Press Record and Mentroo keeps the session as it happens. Later, scrub through it and watch the board fill in while you hear what was said.',
    points: ['Drawing and voices stay in sync', 'Every recording of a board in one list'],
    visual: <ReplayVisual />,
  },
  flashcards: {
    icon: Layers,
    eyebrow: 'Review',
    title: 'Highlights become flashcards',
    body: 'Turn anything you highlight into a card, with a question on the front. Mentroo brings it back when it’s time to go over it again, so it sticks.',
    points: [
      'Made from your own highlights',
      'Spaced out over days, not crammed',
      'Only you see them',
    ],
    visual: (
      <Stage>
        <FlashcardVisual />
      </Stage>
    ),
  },
};

export function FeatureRow({ id, flip }: { id: FeatureId; flip?: boolean }) {
  const f = FEATURES[id];
  return (
    <div id={id} className="grid scroll-mt-24 items-center gap-10 md:grid-cols-2 md:gap-16">
      <div className={cn('reveal', flip && 'md:order-2')}>
        <p className="inline-flex items-center gap-2 font-medium text-brand text-sm">
          <f.icon className="size-4" />
          {f.eyebrow}
        </p>
        <h3 className="mt-3 text-balance font-heading font-medium text-3xl tracking-tight sm:text-4xl">
          {f.title}
        </h3>
        <p className="mt-4 text-lg text-muted-foreground leading-relaxed">{f.body}</p>
        <ul className="mt-7 space-y-3">
          {f.points.map((p) => (
            <li key={p} className="flex items-start gap-3">
              <span className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-secondary text-secondary-foreground">
                <Check className="size-3" strokeWidth={3} />
              </span>
              <span>{p}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className={cn('reveal reveal-scale', flip && 'md:order-1')} style={delay(0.12)}>
        {f.visual}
      </div>
    </div>
  );
}

const CHAPTERS: { label: string; title: string; features: FeatureId[] }[] = [
  { label: 'Before', title: 'Get ready in a click', features: ['start'] },
  { label: 'During', title: 'Draw, talk and read together', features: ['call', 'present', 'read'] },
  { label: 'After', title: 'Keep it, and make it stick', features: ['replay', 'flashcards'] },
];

/** The session, start to finish: before, during and after. */
export function SessionStory() {
  let n = 0;
  return (
    <div className="mt-20 space-y-28">
      {CHAPTERS.map((c) => (
        <div key={c.label} className="space-y-20">
          <div className="reveal flex items-center gap-5">
            <span className="font-hand text-3xl text-brand">{c.label}</span>
            <span className="font-medium text-muted-foreground">{c.title}</span>
            <span className="h-px flex-1 bg-border" />
          </div>
          <div className="space-y-28">
            {c.features.map((id) => (
              <FeatureRow key={id} id={id} flip={n++ % 2 === 1} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ comparison */

const ROWS: { label: string; apart: boolean | string; mentroo: boolean | string }[] = [
  { label: 'Apps to open', apart: 'A call, a whiteboard, a recorder', mentroo: 'One tab' },
  { label: 'Draw and talk in the same place', apart: false, mentroo: true },
  { label: 'Recording you can scrub through the drawing', apart: false, mentroo: true },
  { label: 'Read a PDF together, with highlights', apart: false, mentroo: true },
  { label: 'Guests join without an account', apart: 'Depends on each app', mentroo: true },
  { label: 'Works offline, no sign-up to start', apart: false, mentroo: true },
];

function Cell({ value, strong }: { value: boolean | string; strong?: boolean }) {
  if (typeof value === 'string')
    return (
      <span className={cn('text-sm', strong ? 'font-medium' : 'text-muted-foreground')}>
        {value}
      </span>
    );
  return value ? (
    <span className="inline-flex size-6 items-center justify-center rounded-full bg-brand-fill text-brand-fill-foreground">
      <Check className="size-3.5" strokeWidth={3} />
    </span>
  ) : (
    <span className="inline-flex size-6 items-center justify-center rounded-full bg-muted text-muted-foreground">
      <Minus className="size-3.5" />
    </span>
  );
}

/** Mentroo against the usual stack of separate apps. */
export function Compare() {
  return (
    <section id="compare" className="mx-auto max-w-5xl scroll-mt-20 px-6 py-28">
      <SectionHeading
        title="One tab instead of three."
        body="A video call, a whiteboard app and a screen recorder, stitched together. Or Mentroo."
      />
      <div className="reveal mt-14 overflow-hidden rounded-2xl border bg-card" style={delay(0.1)}>
        <div className="grid grid-cols-[1.4fr_1fr_1fr] items-center border-b bg-muted/40 px-5 py-4 font-medium text-sm sm:px-8">
          <span />
          <span className="text-center text-muted-foreground">Separate apps</span>
          <span className="flex items-center justify-center gap-2">
            <span className="size-2 rounded-full bg-brand" /> Mentroo
          </span>
        </div>
        {ROWS.map((r) => (
          <div
            key={r.label}
            className="grid grid-cols-[1.4fr_1fr_1fr] items-center gap-3 border-b px-5 py-4 last:border-b-0 sm:px-8"
          >
            <span className="text-sm sm:text-base">{r.label}</span>
            <span className="flex justify-center text-center">
              <Cell value={r.apart} />
            </span>
            <span className="flex justify-center text-center">
              <Cell value={r.mentroo} strong />
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ bento */

const BENTO: { icon: LucideIcon; title: string; body: string; visual: ReactNode }[] = [
  {
    icon: Link2,
    title: 'Send a link, that’s it',
    body: 'People open it, type their name and they’re on the board. No account for them, nothing to install.',
    visual: <JoinVisual bare />,
  },
  {
    icon: ShieldCheck,
    title: 'Private by default',
    body: 'Invite viewers or editors by email, or share a guest link. Reset the link whenever you want to end guest access.',
    visual: <ShareVisual />,
  },
];

const EXTRAS = [
  {
    icon: Pointer,
    title: 'Laser pointer',
    body: 'Point at something and everyone sees the trail.',
  },
  { icon: Eye, title: 'Follow anyone', body: 'Click a name to see exactly what they see.' },
  {
    icon: MousePointerClick,
    title: 'Live cursors',
    body: 'See where everyone is and what they’ve selected.',
  },
  { icon: PenLine, title: 'Pen and touch', body: 'Draw with a stylus, a mouse or your finger.' },
  { icon: ImageDown, title: 'Export', body: 'Save any board as a PNG or SVG.' },
  { icon: Download, title: 'Install as an app', body: 'Open it from your dock or home screen.' },
];

/** Cards: a soft light follows the pointer across the card under it. */
function spotlight(e: ReactPointerEvent<HTMLElement>) {
  const card = (e.target as HTMLElement).closest<HTMLElement>('.spotlight');
  if (!card) return;
  const r = card.getBoundingClientRect();
  card.style.setProperty('--x', `${e.clientX - r.left}px`);
  card.style.setProperty('--y', `${e.clientY - r.top}px`);
}

export function Bento() {
  return (
    <section className="mx-auto max-w-6xl px-6 py-28">
      <SectionHeading
        title="Thought through, end to end."
        body="Sharing, privacy and the small things that make a session flow."
      />
      <div className="mt-16 grid gap-4 md:grid-cols-2" onPointerMove={spotlight}>
        {BENTO.map((b, i) => (
          <article
            key={b.title}
            className="reveal spotlight relative flex flex-col overflow-hidden rounded-2xl border bg-card transition-shadow hover:shadow-primary/5 hover:shadow-xl"
            style={delay(i * 0.1)}
          >
            <div className="relative flex min-h-64 items-center justify-center border-b bg-[radial-gradient(var(--border)_1.2px,transparent_1.2px)] bg-muted/40 p-6 [background-size:18px_18px]">
              {b.visual}
            </div>
            <div className="relative p-6 lg:p-8">
              <span className="inline-flex size-9 items-center justify-center rounded-lg bg-secondary text-secondary-foreground">
                <b.icon className="size-4.5" />
              </span>
              <h3 className="mt-4 font-semibold text-lg">{b.title}</h3>
              <p className="mt-2 text-muted-foreground leading-relaxed">{b.body}</p>
            </div>
          </article>
        ))}
      </div>
      <div className="reveal mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border bg-border lg:grid-cols-3">
        {EXTRAS.map(({ icon: Icon, title, body }) => (
          <div
            key={title}
            className="flex flex-col gap-3 bg-card p-5 transition-colors hover:bg-muted/50 sm:flex-row sm:gap-4 sm:p-6"
          >
            <Icon className="mt-0.5 size-5 shrink-0 text-brand" />
            <div>
              <p className="font-medium">{title}</p>
              <p className="mt-1 text-muted-foreground text-sm">{body}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ audiences */

/** Who it's for: a card per audience page. `except` leaves out the page you're on. */
export function AudienceCards({ except }: { except?: string }) {
  const list = AUDIENCES.filter((a) => a.slug !== except);
  return (
    <div
      className={cn('grid gap-4 sm:grid-cols-2', list.length === 4 && 'lg:grid-cols-4')}
      onPointerMove={spotlight}
    >
      {list.map((a, i) => (
        <Link
          key={a.slug}
          href={`/for/${a.slug}`}
          className="reveal spotlight group relative flex flex-col overflow-hidden rounded-2xl border bg-card p-6 transition-shadow hover:shadow-primary/5 hover:shadow-xl"
          style={delay(i * 0.08)}
        >
          <span className="relative inline-flex size-10 items-center justify-center rounded-xl bg-secondary text-secondary-foreground">
            <a.icon className="size-5" />
          </span>
          <span className="relative mt-5 font-semibold text-lg">{a.name}</span>
          <span className="relative mt-2 flex-1 text-muted-foreground text-sm leading-relaxed">
            {a.card}
          </span>
          <span className="relative mt-5 inline-flex items-center gap-1 font-medium text-brand text-sm">
            See how
            <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
          </span>
        </Link>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ FAQ */

export const GENERAL_FAQ = [
  {
    q: 'Is Mentroo free to start?',
    a: 'Yes. Make boards and add PDFs without an account, and create one when you want to share.',
  },
  {
    q: 'Do the people I invite need an account?',
    a: 'People invited by email sign in with that address. Guests can open a shared link and type a name.',
  },
  {
    q: 'Can I use Mentroo without an account?',
    a: 'Yes. Boards and PDFs you add without one stay private on your device, in that browser, and work offline. Sign in when you want to share, talk on a call, record or use them on another device.',
  },
  {
    q: 'Can we read a PDF together?',
    a: 'Yes. Add a PDF to your library and open it with others. Everyone can talk on the call, follow the host’s page and highlight together. Your notes and flashcards stay private to you.',
  },
  {
    q: 'What does a recording include?',
    a: 'Everything drawn, in the order it happened, with the call audio in sync. Everyone on the board sees when recording starts.',
  },
  {
    q: 'How many people can join?',
    a: 'You can invite a group. Everyone hears everyone, and each person sees up to six cameras at a time (the host’s first), which keeps the call light.',
  },
  {
    q: 'Do I need to install anything?',
    a: 'No. Mentroo runs in the browser on computers and tablets. You can also install it as an app if you like.',
  },
  {
    q: 'Who can see my boards?',
    a: 'Boards start restricted. Invite people by email or turn on a link for anyone to view or edit.',
  },
];

export function FaqSection({
  items,
  intro = 'The short version: start free with no account, sign in when you want to share, and only the people you invite ever see your work.',
}: {
  items: { q: string; a: string }[];
  intro?: string;
}) {
  return (
    <section id="faq" className="mx-auto max-w-6xl scroll-mt-20 px-6 py-28">
      <div className="grid gap-12 lg:grid-cols-[1fr_1.6fr] lg:gap-16">
        <div className="reveal lg:sticky lg:top-28 lg:self-start">
          <h2 className="text-balance font-heading font-medium text-3xl tracking-tight sm:text-4xl">
            Questions, answered.
          </h2>
          <p className="mt-4 text-muted-foreground leading-relaxed">{intro}</p>
        </div>
        <div className="reveal divide-y rounded-2xl border bg-card" style={delay(0.1)}>
          {items.map((f) => (
            <details
              key={f.q}
              className="faq group px-6 [&_summary::-webkit-details-marker]:hidden"
            >
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 font-medium transition-colors hover:text-brand">
                {f.q}
                <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full border text-muted-foreground transition-transform duration-300 group-open:rotate-45">
                  <Plus className="size-3.5" />
                </span>
              </summary>
              <p className="pb-5 text-muted-foreground leading-relaxed">{f.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ call to action */

/** The closing call to action: ink in both themes, with a lime glow. */
export function CtaSection({
  title = 'Your next session starts with one click.',
  body = 'Free to start, nothing to install. Sign in when you’re ready to bring people in.',
}: {
  title?: string;
  body?: string;
}) {
  const signedIn = useSignedIn();
  return (
    <section className="px-4 pb-24 sm:px-6">
      <div className="reveal reveal-scale relative mx-auto max-w-6xl overflow-hidden rounded-3xl border border-white/10 bg-[oklch(0.19_0.012_260)] px-6 py-20 text-center text-white sm:py-24">
        <div
          aria-hidden
          className="absolute inset-0 opacity-[0.15] [background-image:radial-gradient(white_1px,transparent_1px)] [background-size:22px_22px] [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)]"
        />
        <div
          aria-hidden
          className={
            release.audiencePages
              ? 'cta-glow -translate-x-1/2 absolute top-[-40%] left-1/2 h-64 w-80 rounded-full bg-[oklch(0.9_0.2_127)] opacity-25 blur-[110px] sm:h-[28rem] sm:w-[44rem]'
              : 'absolute inset-0 bg-[radial-gradient(ellipse_at_top,#baf54e30,transparent_70%)]'
          }
        />
        <div className="relative">
          <h2 className="mx-auto max-w-2xl text-balance font-heading font-medium text-4xl tracking-tight sm:text-5xl">
            {title}
          </h2>
          <p className="mx-auto mt-5 max-w-xl text-lg text-white/70">{body}</p>
          <div className="mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <StartButton className="bg-[oklch(0.9_0.2_127)] text-[oklch(0.21_0.012_260)] hover:bg-[oklch(0.86_0.2_127)]" />
            {!signedIn && (
              <Button
                size="lg"
                variant="ghost"
                className="h-11 px-5 text-base text-white hover:bg-white/10 hover:text-white"
                asChild
              >
                <Link href="/login">
                  Sign in <ArrowRight />
                </Link>
              </Button>
            )}
          </div>
          <p className="mt-6 inline-flex items-center gap-1.5 text-sm text-white/60">
            <ShieldCheck className="size-4" /> Private by default. You choose who gets access.
          </p>
        </div>
      </div>
    </section>
  );
}
