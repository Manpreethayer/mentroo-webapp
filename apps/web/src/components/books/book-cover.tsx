import type { Book } from '@mentroo/shared';
import { cn } from '@/lib/utils';

/** Spine colours for books without a cover image (picked from the title, so they stay put). */
const SPINES = ['#4d7c0f', '#0f766e', '#1d4ed8', '#7c3aed', '#be185d', '#b45309', '#334155'];
const spineOf = (name: string) =>
  SPINES[[...name].reduce((n, c) => n + c.charCodeAt(0), 0) % SPINES.length];

/** A book's cover: page one if we have it, else its title on a coloured cover. */
export function BookCover({
  book,
  className,
}: {
  book: Pick<Book, 'name' | 'coverUrl'>;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'relative block aspect-[3/4] shrink-0 overflow-hidden rounded-md bg-white shadow-sm ring-1 ring-black/10',
        className,
      )}
    >
      {book.coverUrl ? (
        // biome-ignore lint/performance/noImgElement: a signed storage URL, not a page asset
        <img src={book.coverUrl} alt="" className="size-full object-cover object-top" />
      ) : (
        <span
          className="flex size-full items-end p-[12%] font-heading font-medium text-white leading-tight"
          style={{ background: spineOf(book.name) }}
        >
          <span className="line-clamp-4 text-[clamp(0.55rem,2.2cqw,1rem)]">{book.name}</span>
        </span>
      )}
    </span>
  );
}

/** "42% read · page 120" and "3 cards due", from your notebook. */
export function progressText(book: Pick<Book, 'pages' | 'progress'>) {
  const p = book.progress;
  if (!p || (!p.read && !p.cards)) return null;
  const parts: string[] = [];
  if (p.read)
    parts.push(
      `${Math.min(100, Math.round((p.read / book.pages) * 100))}% read, on page ${p.last}`,
    );
  if (p.due) parts.push(`${p.due} ${p.due === 1 ? 'card' : 'cards'} due`);
  return parts.join(' · ') || null;
}

export function ProgressBar({ book }: { book: Pick<Book, 'pages' | 'progress'> }) {
  const read = book.progress?.read ?? 0;
  if (!read) return null;
  const percent = Math.min(100, Math.round((read / book.pages) * 100));
  return (
    <span
      role="progressbar"
      aria-label={`${percent}% read`}
      aria-valuenow={percent}
      className="block h-1 overflow-hidden rounded-full bg-muted"
    >
      <span className="block h-full bg-brand" style={{ width: `${percent}%` }} />
    </span>
  );
}
