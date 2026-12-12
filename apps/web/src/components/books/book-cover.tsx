import type { Book } from '@mentroo/shared';
import { Cloud, HardDrive, Layers } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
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

export const pagesText = (n: number) => `${n} ${n === 1 ? 'page' : 'pages'}`;

/** "42% read · page 120", from your notebook. */
export function progressText(book: Pick<Book, 'pages' | 'progress'>) {
  const p = book.progress;
  if (!p?.read) return null;
  return `${Math.min(100, Math.round((p.read / book.pages) * 100))}% read · page ${p.last}`;
}

/** "2 flashcards to review": your flashcards on the book that are due today. */
export function dueText(book: Pick<Book, 'progress'>) {
  const due = book.progress?.due ?? 0;
  return due ? `${due} ${due === 1 ? 'flashcard' : 'flashcards'} to review` : null;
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

/** Where a board or PDF lives: in the account (synced) or only in this browser (offline). */
export function PlaceIcon({ place }: { place: 'cloud' | 'device' }) {
  const Icon = place === 'cloud' ? Cloud : HardDrive;
  const label =
    place === 'cloud'
      ? 'In your account. Syncs to all your devices.'
      : 'On this device only. Private, and works offline.';
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="shrink-0 text-muted-foreground" role="img" aria-label={label}>
          <Icon className="size-3.5" aria-hidden />
        </span>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * A book in a list: cover, its name on one line (cut with "…", the whole name on hover), where it
 * lives, how far you've read and flashcards to review. `menu` sits over the cover's corner.
 */
export function BookCard({
  href,
  book,
  place,
  caption,
  menu,
}: {
  href: string;
  book: Pick<Book, 'name' | 'coverUrl' | 'pages'> & Partial<Pick<Book, 'progress'>>;
  place: 'cloud' | 'device';
  /** The line under the name when there's no reading progress yet. */
  caption?: string;
  menu?: ReactNode;
}) {
  const progress = book.progress === undefined ? null : progressText(book as Book);
  const due = book.progress === undefined ? null : dueText(book as Book);
  return (
    <div className="group relative">
      <Link href={href} className="block outline-none">
        <BookCover
          book={book}
          className="transition-transform group-hover:-translate-y-0.5 group-focus-within:ring-2 group-focus-within:ring-ring"
        />
      </Link>
      <div className="mt-2 flex items-center gap-1.5">
        <Link href={href} className="min-w-0 flex-1 truncate font-medium text-sm" title={book.name}>
          {book.name}
        </Link>
        <PlaceIcon place={place} />
      </div>
      <span className="mt-0.5 block truncate text-muted-foreground text-xs">
        {progress ?? caption ?? pagesText(book.pages)}
      </span>
      {due && (
        <span className="mt-0.5 flex items-center gap-1 text-brand text-xs">
          <Layers className="size-3 shrink-0" aria-hidden />
          <span className="truncate">{due}</span>
        </span>
      )}
      {book.progress !== undefined && (
        <span className="mt-1 block">
          <ProgressBar book={book as Book} />
        </span>
      )}
      {menu}
    </div>
  );
}
