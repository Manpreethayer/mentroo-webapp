import { truncateText } from '@mentroo/shared/constants';
import { cn } from '@/lib/utils';

// Use the same paper and ink for a device board and an account board.
const papers = ['#cabbff', '#ffd277', '#baf54e', '#ffaec5', '#a8dafa'];

export function BoardInitial({ title }: { title: string }) {
  const initial = truncateText(title.trim(), 1) || '•';
  return (
    <span
      aria-hidden="true"
      className="inline-grid size-9 shrink-0 place-items-center rounded-xl font-heading font-semibold text-[#191a22] text-base shadow-[inset_0_-2px_1px_#0002,0_2px_4px_#0001]"
      style={{ backgroundColor: papers[(initial.codePointAt(0) ?? 0) % papers.length] }}
    >
      {initial.toUpperCase()}
    </span>
  );
}

export function BoardCover({ title, previewUrl }: { title: string; previewUrl?: string | null }) {
  return (
    <span
      className={cn(
        'relative grid aspect-[16/9] place-items-center overflow-hidden rounded-xl border border-border/80',
        previewUrl ? 'bg-[#fcfbf8]' : 'canvas-dots bg-muted/45 text-muted-foreground',
      )}
    >
      {previewUrl ? (
        // biome-ignore lint/performance/noImgElement: blob URLs or signed preview URLs
        <img
          src={previewUrl}
          alt=""
          loading="lazy"
          decoding="async"
          className="absolute inset-0 size-full object-contain p-2"
        />
      ) : (
        <span className="-rotate-6">
          <BoardInitial title={title} />
        </span>
      )}
    </span>
  );
}

/** A little stack of boards in the empty dashboard. */
export function BoardStack() {
  return (
    <div aria-hidden="true" className="relative mb-7 h-[100px] w-[150px]">
      <div className="absolute inset-0 -translate-x-3 -rotate-12 rounded-2xl border border-black/10 bg-[#cabbff] shadow-md" />
      <div className="absolute inset-0 translate-x-3 rotate-6 rounded-2xl border border-black/10 bg-brand-fill shadow-md" />
      <div className="canvas-dots absolute inset-0 translate-y-2 -rotate-3 rounded-2xl border bg-card shadow-[0_3px_0_var(--border),0_12px_18px_-8px_#15181e40]">
        <svg viewBox="0 0 150 100" fill="none" aria-hidden="true">
          <path
            d="M23 68Q42 14 58 53C73 97 84 9 118 32"
            stroke="currentColor"
            strokeWidth="4"
            strokeLinecap="round"
          />
          <path
            d="M92 61L137 48L120 93L111 72Z"
            fill="#b199ff"
            stroke="#2d2347"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <path
            d="M41 27L37 17M31 34L20 30M56 24L61 14"
            stroke="#f3a31a"
            strokeWidth="4"
            strokeLinecap="round"
          />
        </svg>
      </div>
    </div>
  );
}
