import { FEATURES } from '@mentroo/shared/constants';
import { ArrowUpRight, CloudCheck, ContactRound, Pencil, Users } from 'lucide-react';
import Link from 'next/link';
import styles from '@/components/landing/desk.module.css';
import { DeskArt } from '@/components/landing/desk-art';
import { DrawableHero } from '@/components/landing/drawable-hero';
import { HeroActions } from '@/components/landing/hero-actions';
import { PageShowcase } from '@/components/landing/page-showcase';
import { RevealOnScroll } from '@/components/landing/reveal';
import {
  AudienceCards,
  Bento,
  Compare,
  CtaSection,
  FaqSection,
  GENERAL_FAQ,
  Marker,
  SectionHeading,
  SessionStory,
} from '@/components/landing/sections';
import { SiteFooter } from '@/components/landing/site-footer';
import { SiteHeader } from '@/components/landing/site-header';
import { SketchBoard } from '@/components/landing/sketch-board';
import { SketchProvider } from '@/components/landing/sketch-provider';
import { UsesMarquee } from '@/components/landing/uses-marquee';

export default function Landing() {
  if (FEATURES.audiencePages) return <FullLanding />;
  return (
    <div className="min-h-full">
      <SiteHeader />
      <SketchProvider>
        <main>
          <section className={styles.desk}>
            <div className="relative mx-auto max-w-6xl px-5 pt-10 pb-9 text-center sm:pt-14 sm:pb-12">
              <DeskArt />
              <Link
                prefetch={false}
                href="/dashboard/page"
                className="relative mb-4 inline-flex min-h-11 items-center gap-2 rounded-full border bg-card/90 px-4 text-sm font-medium shadow-xs transition-colors hover:bg-secondary"
              >
                <ContactRound size={17} className="text-brand" /> Create your page{' '}
                <ArrowUpRight size={15} />
              </Link>
              <h1 className="relative font-heading font-medium text-[clamp(2.1rem,7.4vw,5.75rem)] leading-[1.04] tracking-[-0.028em] max-sm:text-[10vw]">
                Explain anything,
                <br />
                <span className="italic">
                  <Marker>together.</Marker>
                </span>
              </h1>
              <p className="relative mx-auto mt-6 max-w-[min(31rem,78%)] text-balance text-base text-muted-foreground leading-relaxed sm:text-lg">
                Sketch an idea, teach a lesson or solve a problem on a shared whiteboard in real
                time.
              </p>
              <HeroActions />
              <p className="mt-4 text-muted-foreground text-sm">
                Draw without signing up. Sign in to share.{' '}
                <a href="/privacy#younger-learners" className="underline underline-offset-2">
                  For families
                </a>
                .
              </p>
            </div>
            <div className="mx-auto max-w-5xl px-3 pb-16 sm:px-8">
              <SketchBoard />
            </div>
          </section>
          <section
            id="features"
            aria-label="Whiteboard features"
            className="mx-auto grid max-w-5xl scroll-mt-20 gap-9 border-b px-7 pt-5 pb-14 sm:px-8 md:grid-cols-3 md:pt-12 md:pb-20"
          >
            {[
              {
                Icon: Pencil,
                tone: 'bg-[#ffe4a1] -rotate-6',
                title: 'Draw freely',
                text: 'Sketch a diagram, write out a solution or drop in an image. Your browser saves your work as you draw.',
              },
              {
                Icon: Users,
                tone: 'bg-[#dfd3ff] rotate-6',
                title: 'Invite collaborators',
                text: 'Invite people by email or share a guest link to a board or collection. Choose who can view or edit.',
              },
              {
                Icon: CloudCheck,
                tone: 'bg-brand-fill -rotate-3',
                title: 'Keep your work',
                text: 'Reopen a board on this device, even offline. Move it to your account to pick up on another device.',
              },
            ].map(({ Icon, title, text, tone }) => (
              <div key={title}>
                <span
                  className={`inline-grid size-12 place-items-center rounded-2xl text-[#15181e] shadow-[inset_0_-3px_0_#0002,0_4px_6px_#0001] ${tone}`}
                >
                  <Icon className="size-6" aria-hidden />
                </span>
                <h2 className="mt-4 font-heading text-2xl font-medium">{title}</h2>
                <p className="mt-2 text-muted-foreground leading-relaxed">{text}</p>
              </div>
            ))}
          </section>
          <PageShowcase />
          <FaqSection
            intro="A few things to know before you share your first board."
            items={[
              {
                q: 'Where are my boards saved?',
                a: 'A board you start here lives in this browser. Back it up from the sidebar before clearing browser data, or move it to your account.',
              },
              {
                q: 'Who needs to sign in?',
                a: 'Sign in to share. People invited by email sign in with that address. Guests can use an “Anyone with the link” invitation without an account.',
              },
              {
                q: 'How do I share several boards at once?',
                a: 'Open Collections, choose New collection and add your boards. Use Share collection to invite people. They’ll also have access to future boards in it.',
              },
              {
                q: 'Can I share a portfolio without giving anyone edit access?',
                a: 'Yes. Sign in and open My Page to add links, social profiles and featured work. Anyone with your public link can view those drawings, including future edits. Your page stays private until you publish it.',
              },
              {
                q: 'Can I control who draws?',
                a: 'Yes. Open Share to choose Viewer or Editor for each invitation or the guest link. Resetting the link ends link-only access and keeps email invitations active.',
              },
              {
                q: 'Can I take a copy with me?',
                a: 'Open the board menu and choose Export to save an image as PNG or SVG.',
              },
            ]}
          />
          <CtaSection title="Ready to draw?" />
        </main>
      </SketchProvider>
      <SiteFooter />
      <RevealOnScroll />
    </div>
  );
}

function FullLanding() {
  return (
    <div className="min-h-full">
      <SiteHeader />

      <main>
        {/* Hero */}
        <section className="relative isolate overflow-hidden">
          <div
            aria-hidden
            className="-z-10 absolute inset-0 [background-image:radial-gradient(var(--border)_1.5px,transparent_1.5px)] [background-size:22px_22px] [mask-image:radial-gradient(ellipse_at_top,black_25%,transparent_70%)]"
          />
          <div className="mx-auto max-w-6xl px-6 pt-16 pb-10 text-center sm:pt-24">
            <h1 className="mx-auto max-w-4xl text-balance font-heading font-medium text-5xl tracking-tight sm:text-7xl">
              Explain anything, <Marker>together</Marker>.
            </h1>
            <p className="mx-auto mt-8 max-w-2xl text-balance text-lg text-muted-foreground">
              The whiteboard with the call built in. Draw, talk and read PDFs on one board, record
              it, and come back to it whenever you need.
            </p>
            <HeroActions />
            <p className="mt-4 text-muted-foreground text-sm">
              Free to start. No sign-up: boards and PDFs stay private on your device and work
              offline.
            </p>
          </div>
          <div className="mx-auto max-w-5xl px-4 pb-16 sm:px-6">
            <DrawableHero />
          </div>
        </section>

        {/* Who it's for, at a glance */}
        <section className="border-y bg-card/40 py-12">
          <p className="mb-8 text-center font-medium text-muted-foreground text-sm">
            Made for anyone who explains things out loud
          </p>
          <UsesMarquee />
        </section>

        {/* A session, before, during and after */}
        <section id="features" className="mx-auto max-w-6xl scroll-mt-20 px-6 pt-28 pb-8">
          <SectionHeading
            title="Draw it, say it, keep it."
            body="Everything a session needs, from getting ready to going over it again later."
          />
          <SessionStory />
        </section>

        <Compare />

        <Bento />
        <PageShowcase />

        {/* Use cases */}
        <section id="who" className="scroll-mt-20 border-y bg-card/40">
          <div className="mx-auto max-w-6xl px-6 py-28">
            <SectionHeading
              title="Made for the way you explain."
              body="One board, many kinds of sessions. See how Mentroo fits yours."
            />
            <div className="mt-14">
              <AudienceCards />
            </div>
            <p className="reveal mt-10 text-center text-muted-foreground text-sm">
              Something else in mind?{' '}
              <Link
                href="/dashboard"
                className="font-medium text-foreground underline-offset-4 hover:underline"
              >
                Open a board and try it
              </Link>
              .
            </p>
          </div>
        </section>

        <FaqSection items={GENERAL_FAQ} />

        <CtaSection />
      </main>

      <SiteFooter />
      <RevealOnScroll />
    </div>
  );
}
