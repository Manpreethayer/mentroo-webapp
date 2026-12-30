import { FEATURES } from '@mentroo/shared/constants';
import Link from 'next/link';
import { Logo } from '@/components/logo';
import { ThemeToggle } from '@/components/theme-toggle';
import { AUDIENCES } from '@/lib/audiences';

const COLUMNS: { title: string; links: [string, string][] }[] = [
  {
    title: 'Product',
    links: [
      ['Features', '/#features'],
      ['Compare', '/#compare'],
      ['FAQ', '/#faq'],
    ],
  },
  {
    title: 'Use cases',
    links: AUDIENCES.map((a) => [a.name, `/for/${a.slug}`]),
  },
  {
    title: 'Get started',
    links: [
      ['Your boards', '/dashboard'],
      ['Create your page', '/dashboard/page'],
      ['Your library', '/dashboard/books'],
      ['Sign in', '/login'],
    ],
  },
  {
    title: 'Legal',
    links: [
      ['Privacy', '/privacy'],
      ['Account and data deletion', '/delete-account'],
      ['Terms', '/terms'],
      ['Acceptable use', '/acceptable-use'],
      ['Security', '/security'],
      ['Report abuse', '/report-abuse'],
      ['Subprocessors', '/subprocessors'],
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="border-t bg-card/40">
      <div className="mx-auto grid max-w-6xl gap-10 px-6 py-14 sm:grid-cols-2 lg:grid-flow-col lg:auto-cols-fr lg:grid-cols-none">
        <div className="space-y-4 sm:col-span-2 lg:col-span-1">
          <Logo />
          <p className="max-w-xs text-muted-foreground text-sm leading-relaxed">
            {FEATURES.audiencePages
              ? 'Explain anything, together. Draw, talk and read on one board, and keep it to watch again.'
              : 'A shared whiteboard for explaining ideas together.'}
          </p>
        </div>
        {COLUMNS.filter((c) => FEATURES.audiencePages || c.title !== 'Use cases').map((c) => (
          <div key={c.title}>
            <p className="font-medium text-sm">{c.title}</p>
            <ul className="mt-4 space-y-3 text-muted-foreground text-sm">
              {c.links
                .filter(
                  ([, href]) =>
                    (FEATURES.books || href !== '/dashboard/books') &&
                    (FEATURES.audiencePages || href !== '/#compare'),
                )
                .map(([label, href]) => (
                  <li key={href}>
                    {href.startsWith('/#') ? (
                      <a href={href} className="transition-colors hover:text-foreground">
                        {label}
                      </a>
                    ) : (
                      <Link
                        href={href}
                        prefetch={href === '/dashboard/page' ? false : null}
                        className="transition-colors hover:text-foreground"
                      >
                        {label}
                      </Link>
                    )}
                  </li>
                ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-6 py-6 text-muted-foreground text-sm">
          <span>© {new Date().getFullYear()} Mentroo</span>
          <ThemeToggle />
        </div>
      </div>
    </footer>
  );
}
