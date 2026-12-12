'use client';
import { audience } from '@/lib/audiences';
import { DrawableHero } from './drawable-hero';
import { HeroActions } from './hero-actions';
import { RevealOnScroll } from './reveal';
import {
  AudienceCards,
  CtaSection,
  delay,
  FaqSection,
  FeatureRow,
  GENERAL_FAQ,
  MarkedHeadline,
  SectionHeading,
} from './sections';
import { SiteFooter } from './site-footer';
import { SiteHeader } from './site-header';

/** A use-case page: the same product, told for one group (see lib/audiences.ts). */
export function AudiencePage({ slug }: { slug: string }) {
  const a = audience(slug);
  if (!a) return null;
  const general = GENERAL_FAQ.filter((g) =>
    [
      'Is Mentroo free to start?',
      'Do I need to install anything?',
      'Who can see my boards?',
    ].includes(g.q),
  );
  return (
    <div className="min-h-full">
      <SiteHeader />
      <main>
        <section className="relative isolate overflow-hidden">
          <div
            aria-hidden
            className="-z-10 absolute inset-0 [background-image:radial-gradient(var(--border)_1.5px,transparent_1.5px)] [background-size:22px_22px] [mask-image:radial-gradient(ellipse_at_top,black_25%,transparent_70%)]"
          />
          <div className="mx-auto max-w-6xl px-6 pt-16 pb-10 text-center sm:pt-24">
            <p className="inline-flex items-center gap-2 font-medium text-brand text-sm">
              <a.icon className="size-4" /> Mentroo for {a.name.toLowerCase()}
            </p>
            <h1 className="mx-auto mt-5 max-w-4xl text-balance font-heading font-medium text-4xl tracking-tight sm:text-6xl">
              <MarkedHeadline text={a.headline} highlight={a.highlight} />
            </h1>
            <p className="mx-auto mt-8 max-w-2xl text-balance text-lg text-muted-foreground">
              {a.intro}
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

        <section className="border-y bg-card/40">
          <div className="mx-auto grid max-w-6xl gap-10 px-6 py-20 md:grid-cols-3">
            {a.uses.map((u, i) => (
              <div key={u.title} className="reveal" style={delay(i * 0.08)}>
                <span className="inline-flex size-10 items-center justify-center rounded-xl bg-secondary text-secondary-foreground">
                  <u.icon className="size-5" />
                </span>
                <h2 className="mt-5 font-semibold text-lg">{u.title}</h2>
                <p className="mt-2 text-muted-foreground leading-relaxed">{u.body}</p>
              </div>
            ))}
          </div>
        </section>

        <section id="how" className="mx-auto max-w-6xl scroll-mt-20 px-6 pt-28 pb-8">
          <SectionHeading title="How it works for you." />
          <div className="mt-20 space-y-28">
            {a.features.map((id, i) => (
              <FeatureRow key={id} id={id} flip={i % 2 === 1} />
            ))}
          </div>
        </section>

        <FaqSection items={[...a.faq, ...general]} />

        <section className="border-t bg-card/40">
          <div className="mx-auto max-w-6xl px-6 py-24">
            <SectionHeading title="Also made for" />
            <div className="mt-12">
              <AudienceCards except={a.slug} />
            </div>
          </div>
        </section>

        <div className="pt-24">
          <CtaSection />
        </div>
      </main>
      <SiteFooter />
      <RevealOnScroll />
    </div>
  );
}
