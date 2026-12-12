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
      ['Your library', '/dashboard/books'],
      ['Sign in', '/login'],
    ],
  },
  {
    title: 'Legal',
    links: [
      ['Privacy', '/privacy'],
      ['Terms', '/terms'],
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="border-t bg-card/40">
      <div className="mx-auto grid max-w-6xl gap-10 px-6 py-14 sm:grid-cols-2 lg:grid-cols-[1.6fr_1fr_1fr_1fr_1fr]">
        <div className="space-y-4 sm:col-span-2 lg:col-span-1">
          <Logo />
          <p className="max-w-xs text-muted-foreground text-sm leading-relaxed">
            Explain anything, together. Draw, talk and read on one board, and keep it to watch
            again.
          </p>
        </div>
        {COLUMNS.map((c) => (
          <div key={c.title}>
            <p className="font-medium text-sm">{c.title}</p>
            <ul className="mt-4 space-y-3 text-muted-foreground text-sm">
              {c.links.map(([label, href]) => (
                <li key={href}>
                  {href.startsWith('/#') ? (
                    <a href={href} className="transition-colors hover:text-foreground">
                      {label}
                    </a>
                  ) : (
                    <Link href={href} className="transition-colors hover:text-foreground">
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
