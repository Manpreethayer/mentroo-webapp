import Link from 'next/link';
import { cn } from '@/lib/utils';

/** The mark: an "M" drawn like a single pen stroke, on the primary colour. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn('size-7', className)}>
      <rect width="32" height="32" rx="9" className="fill-primary" />
      <path
        d="M8 22V11l8 7 8-7v11"
        fill="none"
        className="stroke-primary-foreground"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Logo({ className, href = '/' }: { className?: string; href?: string }) {
  return (
    <Link
      href={href}
      className={cn('inline-flex items-center gap-2 font-semibold tracking-tight', className)}
    >
      <LogoMark />
      <span className="text-lg">Mentroo</span>
    </Link>
  );
}
