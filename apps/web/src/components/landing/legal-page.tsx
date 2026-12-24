import type { ReactNode } from 'react';
import { LEGAL } from '@/lib/legal';
import { SiteFooter } from './site-footer';
import { SiteHeader } from './site-header';

/** A plain, readable page for the legal text. */
export function LegalPage({
  title,
  intro,
  children,
}: {
  title: string;
  intro: string;
  children: ReactNode;
}) {
  return (
    <div className="min-h-full">
      <SiteHeader />
      <main className="mx-auto max-w-3xl px-6 pt-16 pb-28 sm:pt-24">
        {LEGAL.draft && (
          <p className="mb-10 rounded-xl border border-highlight/40 bg-warning px-4 py-3 text-sm text-warning-foreground">
            Draft for private testing. These policies are not yet in effect. Use test data only.
          </p>
        )}
        <h1 className="font-heading font-medium text-4xl tracking-tight sm:text-5xl">{title}</h1>
        <p className="mt-4 text-muted-foreground text-sm">
          Version {LEGAL.version} · Updated {LEGAL.updated}
          {!LEGAL.draft && <> · Effective {LEGAL.effective}</>}
        </p>
        <p className="mt-8 text-lg text-muted-foreground leading-relaxed">{intro}</p>
        <div className="mt-12 space-y-10 leading-relaxed [&_a]:font-medium [&_a]:underline [&_a]:underline-offset-4 [&_h2]:font-heading [&_h2]:font-medium [&_h2]:text-2xl [&_h2]:tracking-tight [&_li]:mt-2 [&_p]:mt-3 [&_p]:text-muted-foreground [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:text-muted-foreground">
          {children}
          <section>
            <h2>Contact and grievances</h2>
            {LEGAL.operator && (
              <p>
                Mentroo is operated by {LEGAL.operator}, {LEGAL.businessAddress}.
              </p>
            )}
            <p>
              For help, email <a href={`mailto:${LEGAL.support}`}>{LEGAL.support}</a>. For a privacy
              request, contact <a href={`mailto:${LEGAL.privacy}`}>{LEGAL.privacy}</a>. You can also{' '}
              <a href="/report-abuse">report content or appeal a decision</a> without an account.
            </p>
            {LEGAL.grievanceOfficer && (
              <p>
                Grievance officer · {LEGAL.grievanceOfficer} ·{' '}
                <a href={`mailto:${LEGAL.grievanceEmail}`}>{LEGAL.grievanceEmail}</a>
              </p>
            )}
          </section>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
