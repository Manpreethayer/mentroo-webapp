'use client';

import { FEATURES } from '@mentroo/shared/constants';
import { LogIn } from 'lucide-react';
import { Button } from '@/components/ui/button';

/**
 * A page that needs an account (recordings, what's shared with you, deleted boards), signed
 * out: what it's for, and Sign in (which comes back here).
 */
export function SignInPrompt({
  icon,
  title,
  message,
  embedded = false,
}: {
  icon: React.ReactNode;
  title: string;
  message: string;
  embedded?: boolean;
}) {
  const next = typeof location === 'undefined' ? '/dashboard' : location.pathname;
  return (
    <div className={embedded ? undefined : 'mx-auto w-full max-w-5xl px-4 py-8 sm:px-8 sm:py-10'}>
      {!embedded && <h1 className="font-heading font-medium text-3xl tracking-tight">{title}</h1>}
      <div className="mt-6 flex flex-col items-center rounded-2xl border bg-card px-6 py-14 text-center">
        <span className="text-muted-foreground [&_svg]:size-8">{icon}</span>
        <p className="mt-3 max-w-md text-muted-foreground text-sm">{message}</p>
        <Button asChild className="mt-5 h-11 rounded-xl px-5">
          <a href={`/login?next=${encodeURIComponent(next)}`}>
            <LogIn /> Sign in
          </a>
        </Button>
        <p className="mt-3 text-muted-foreground text-xs">
          {FEATURES.books ? 'Boards and PDFs' : 'Boards'} on this device stay here until you move
          them.
        </p>
      </div>
    </div>
  );
}
