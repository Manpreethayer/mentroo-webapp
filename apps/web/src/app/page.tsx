import Link from 'next/link';
import { DrawableHero } from '@/components/landing/drawable-hero';
import { HeroActions } from '@/components/landing/hero-actions';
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
import { UsesMarquee } from '@/components/landing/uses-marquee';

export default function Landing() {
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
