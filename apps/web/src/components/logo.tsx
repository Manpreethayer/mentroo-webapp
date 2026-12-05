import Link from 'next/link';
import { cn } from '@/lib/utils';

/**
 * Mentroo's mark, "the leap": roo as in kangaroo. A small hop, a big hop, and a landing on the
 * goal. Learning moves in leaps. Drawn in ink on lime.
 *
 * The mark keeps fixed colours in both themes (a logo shouldn't change colour); lime reads on
 * paper and on ink alike. Below ~24px the two hops blur together, so small uses (the favicon,
 * a 16px badge) take the simple form: one leap, from start to goal.
 */
export const MARK = {
  tile: '#baf54e',
  line: '#15181e',
  goal: '#15181e',
  full: {
    hops: ['M6 21.5Q9.8 7.5 13.6 21.5', 'M13.6 21.5Q19.8 -7 25.8 18.8'],
    width: 2.5,
    dots: [
      { cx: 6, cy: 21.5, r: 2.1 },
      { cx: 13.6, cy: 21.5, r: 2.1 },
    ],
    goal: { cx: 25.8, cy: 19.8, r: 3.3 },
  },
  simple: {
    hops: ['M7.5 22.5Q15.5 -9 24.5 19'],
    width: 3.2,
    dots: [{ cx: 7.5, cy: 22.5, r: 2.8 }],
    goal: { cx: 24.5, cy: 20.2, r: 4 },
  },
} as const;

/**
 * The mark as a plain <svg> with inline attributes only, for generated images (app icons, the
 * share image), which don't have our CSS. `bleed` fills the square edge to edge: iOS and
 * Android round the corners themselves.
 */
export function markSvg(size: number, { simple = false, bleed = false } = {}) {
  const m = simple ? MARK.simple : MARK.full;
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" role="img" aria-label="Mentroo">
      <rect width="32" height="32" rx={bleed ? 0 : 9} fill={MARK.tile} />
      {m.hops.map((d) => (
        <path
          key={d}
          d={d}
          fill="none"
          stroke={MARK.line}
          strokeWidth={m.width}
          strokeLinecap="round"
        />
      ))}
      {m.dots.map((c) => (
        <circle key={c.cx} cx={c.cx} cy={c.cy} r={c.r} fill={MARK.line} />
      ))}
      <circle cx={m.goal.cx} cy={m.goal.cy} r={m.goal.r} fill={MARK.goal} />
    </svg>
  );
}

export function LogoMark({ className, simple }: { className?: string; simple?: boolean }) {
  const m = simple ? MARK.simple : MARK.full;
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn('size-7 shrink-0', className)}>
      <rect width="32" height="32" rx="9" fill={MARK.tile} />
      <g fill="none" stroke={MARK.line} strokeWidth={m.width} strokeLinecap="round">
        {m.hops.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
      {m.dots.map((c) => (
        <circle key={c.cx} {...c} fill={MARK.line} />
      ))}
      <circle {...m.goal} fill={MARK.goal} />
    </svg>
  );
}

/** The name, set in the heading serif. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn('font-heading font-semibold text-lg tracking-tight', className)}>
      Mentroo
    </span>
  );
}

export function Logo({ className, href = '/' }: { className?: string; href?: string }) {
  return (
    <Link href={href} className={cn('inline-flex items-center gap-2', className)}>
      <LogoMark />
      <Wordmark />
    </Link>
  );
}
