'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Logo } from '@/components/logo';
import { ThemeToggle } from '@/components/theme-toggle';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useSignedIn } from './use-signed-in';

const NAV = [
  ['Features', '/#features'],
  ['Compare', '/#compare'],
  ['Use cases', '/#who'],
  ['FAQ', '/#faq'],
] as const;

/** The marketing pages' header: a border appears once you scroll. */
export function SiteHeader() {
  const signedIn = useSignedIn();
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <header
      className={cn(
        'sticky top-0 z-30 border-b bg-background/80 backdrop-blur-md transition-[border-color,box-shadow] supports-[backdrop-filter]:bg-background/60',
        scrolled ? 'border-border shadow-xs' : 'border-transparent',
      )}
    >
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-4">
        <Logo />
        <nav className="hidden items-center gap-7 text-muted-foreground text-sm md:flex">
          {NAV.map(([label, href]) => (
            <a key={href} href={href} className="transition-colors hover:text-foreground">
              {label}
            </a>
          ))}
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
  );
}
