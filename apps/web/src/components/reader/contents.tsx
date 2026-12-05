'use client';

import type { ReaderBookmark } from '@mentroo/shared';
import {
  Bookmark,
  Check,
  GalleryVerticalEnd,
  Layers,
  Lock,
  type LucideIcon,
  NotebookPen,
  Search,
  X,
} from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { useEffect, useRef, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { countPages, parseRanges } from '@/lib/page-ranges';
import { pageText } from '@/lib/pdf';
import { cn } from '@/lib/utils';

export type ContentsTab = 'pages' | 'search' | 'notes' | 'bookmarks' | 'cards';

const THUMB_W = 92;

/** A page in miniature, drawn only once it scrolls into view. */
function Thumb({
  pdf,
  number,
  active,
  bookmarked,
  read,
  onClick,
}: {
  pdf: PDFDocumentProxy;
  number: number;
  active: boolean;
  bookmarked: boolean;
  read: boolean;
  onClick: () => void;
}) {
  const box = useRef<HTMLButtonElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [ratio, setRatio] = useState(1.3);

  useEffect(() => {
    const el = box.current;
    if (!el || src) return;
    let cancelled = false;
    const io = new IntersectionObserver(
      async ([entry]) => {
        if (!entry?.isIntersecting) return;
        io.disconnect();
        try {
          const page = await pdf.getPage(number);
          const v = page.getViewport({ scale: 1 });
          const scale = (THUMB_W * 2) / v.width;
          const viewport = page.getViewport({ scale });
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(viewport.width);
          canvas.height = Math.round(viewport.height);
          await page.render({ canvas, viewport }).promise;
          if (cancelled) return;
          setRatio(v.height / v.width);
          setSrc(canvas.toDataURL('image/jpeg', 0.7));
        } catch {
          // A page that won't render keeps its placeholder.
        }
      },
      { rootMargin: '300px' },
    );
    io.observe(el);
    return () => {
      cancelled = true;
      io.disconnect();
    };
  }, [pdf, number, src]);

  return (
    <button
      ref={box}
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className="group flex flex-col items-center gap-1 rounded-md p-1.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span
        className={cn(
          'relative block overflow-hidden rounded-sm bg-white ring-1 ring-black/10 transition-shadow',
          active ? 'ring-2 ring-brand' : 'group-hover:ring-black/30',
        )}
        style={{ width: THUMB_W, height: THUMB_W * ratio }}
      >
        {/* biome-ignore lint/performance/noImgElement: a canvas drawn here, not a page asset */}
        {src && <img src={src} alt="" className="size-full" />}
        {bookmarked && (
          <Bookmark className="absolute top-0 right-1 size-4 fill-highlight stroke-highlight-foreground/60" />
        )}
      </span>
      <span
        className={cn(
          'flex items-center gap-0.5 tabular-nums',
          active ? 'font-medium' : 'text-muted-foreground',
        )}
      >
        {number}
        {read && <Check className="size-3 text-brand" aria-label="read" />}
      </span>
    </button>
  );
}

function Pages({
  pdf,
  page,
  bookmarked,
  read,
  onGo,
}: {
  pdf: PDFDocumentProxy;
  page: number;
  bookmarked: Set<number>;
  read: string;
  onGo: (page: number) => void;
}) {
  const ranges = parseRanges(read);
  const isRead = (n: number) => ranges.some(([a, b]) => n >= a && n <= b);
  const count = countPages(read);
  const percent = Math.min(100, Math.round((count / pdf.numPages) * 100));
  const list = useRef<HTMLDivElement>(null);
  // Keep the page you're on in view as you read.
  useEffect(() => {
    list.current
      ?.querySelector(`[data-thumb="${page}"]`)
      ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [page]);
  return (
    <>
      <div className="px-3 pb-2">
        <div className="mb-1 text-muted-foreground text-xs">
          You’ve read {count} of {pdf.numPages} pages ({percent}%)
        </div>
        <div className="h-1 overflow-hidden rounded-full bg-muted">
          <div className="h-full bg-brand transition-[width]" style={{ width: `${percent}%` }} />
        </div>
      </div>
      <div
        ref={list}
        className="grid min-h-0 flex-1 auto-rows-max grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] justify-items-center overflow-y-auto p-2 pt-0"
      >
        {Array.from({ length: pdf.numPages }, (_, i) => i + 1).map((n) => (
          <div key={n} data-thumb={n}>
            <Thumb
              pdf={pdf}
              number={n}
              active={n === page}
              bookmarked={bookmarked.has(n)}
              read={isRead(n)}
              onClick={() => onGo(n)}
            />
          </div>
        ))}
      </div>
    </>
  );
}

interface Hit {
  page: number;
  before: string;
  match: string;
  after: string;
}

const MAX_HITS = 300;

/** Find words in the PDF, page by page, as the pages' text arrives. */
function SearchTab({
  pdf,
  query,
  onQuery,
  onGo,
}: {
  pdf: PDFDocumentProxy;
  query: string;
  onQuery: (q: string) => void;
  onGo: (page: number) => void;
}) {
  const [hits, setHits] = useState<Hit[]>([]);
  const [searched, setSearched] = useState(0);
  const [text, setText] = useState(query);

  useEffect(() => {
    const t = setTimeout(() => onQuery(text.trim()), 250);
    return () => clearTimeout(t);
  }, [text, onQuery]);

  useEffect(() => {
    setHits([]);
    setSearched(0);
    const q = query.toLowerCase();
    if (q.length < 2) return;
    let cancelled = false;
    void (async () => {
      const found: Hit[] = [];
      for (let n = 1; n <= pdf.numPages && !cancelled && found.length < MAX_HITS; n++) {
        const t = await pageText(pdf, n);
        const lower = t.toLowerCase();
        let i = lower.indexOf(q);
        while (i >= 0 && found.length < MAX_HITS) {
          found.push({
            page: n,
            before: t.slice(Math.max(0, i - 40), i),
            match: t.slice(i, i + q.length),
            after: t.slice(i + q.length, i + q.length + 60),
          });
          i = lower.indexOf(q, i + q.length);
        }
        if (n % 10 === 0 || n === pdf.numPages) {
          if (cancelled) return;
          setHits([...found]);
          setSearched(n);
        }
      }
      if (!cancelled) {
        setHits([...found]);
        setSearched(pdf.numPages);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pdf, query]);

  const done = searched === pdf.numPages;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="relative p-2">
        <Search className="pointer-events-none absolute top-1/2 left-4.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Find in this PDF"
          aria-label="Find in this PDF"
          className="pr-8 pl-8"
        />
        {text && (
          <button
            type="button"
            aria-label="Clear"
            onClick={() => setText('')}
            className="absolute top-1/2 right-4 -translate-y-1/2 text-muted-foreground hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        )}
      </div>
      <div className="px-3 pb-1 text-muted-foreground text-xs" aria-live="polite">
        {query.length < 2
          ? 'Type at least 2 letters.'
          : `${hits.length}${hits.length >= MAX_HITS ? '+' : ''} found${done ? '' : ` · searching page ${searched + 1} of ${pdf.numPages}…`}`}
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
        {hits.map((h, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: hits are only ever replaced as a whole
          <li key={i}>
            <button
              type="button"
              onClick={() => onGo(h.page)}
              className="w-full rounded-md px-2 py-1.5 text-left text-xs hover:bg-accent"
            >
              <span className="mb-0.5 block font-medium text-muted-foreground">Page {h.page}</span>
              <span className="line-clamp-2">
                …{h.before}
                <mark className="rounded-sm bg-highlight px-0.5 text-highlight-foreground">
                  {h.match}
                </mark>
                {h.after}…
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Bookmarks({
  bookmarks,
  canEdit,
  privateIds,
  onGo,
  onRename,
  onRemove,
}: {
  bookmarks: [string, ReaderBookmark][];
  canEdit: (id: string) => boolean;
  privateIds: Set<string>;
  onGo: (page: number) => void;
  onRename: (id: string, name: string) => void;
  onRemove: (id: string) => void;
}) {
  if (!bookmarks.length)
    return (
      <p className="p-4 text-muted-foreground text-sm">
        No bookmarks yet. Use the bookmark button at the top to mark a page.
      </p>
    );
  return (
    <ul className="min-h-0 flex-1 overflow-y-auto p-1.5">
      {bookmarks.map(([id, b]) => (
        <li key={id} className="group flex items-center gap-1 rounded-md hover:bg-accent">
          <button
            type="button"
            onClick={() => onGo(b.page)}
            className="w-10 shrink-0 py-2 pl-2 text-left text-muted-foreground text-xs tabular-nums"
          >
            p. {b.page}
          </button>
          {privateIds.has(id) && (
            <Lock className="size-3 shrink-0 text-muted-foreground" aria-label="Only you" />
          )}
          {canEdit(id) ? (
            <input
              defaultValue={b.name}
              aria-label={`Name of the bookmark on page ${b.page}`}
              maxLength={80}
              onFocus={() => onGo(b.page)}
              onBlur={(e) => {
                const name = e.target.value.trim();
                if (name && name !== b.name) onRename(id, name);
                else e.target.value = b.name;
              }}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              className="min-w-0 flex-1 truncate rounded bg-transparent px-1 py-1 text-sm outline-none focus:bg-background focus:ring-1 focus:ring-ring"
            />
          ) : (
            <button
              type="button"
              onClick={() => onGo(b.page)}
              className="min-w-0 flex-1 truncate py-1.5 text-left text-sm"
            >
              {b.name}
            </button>
          )}
          {canEdit(id) && (
            <button
              type="button"
              aria-label={`Remove the bookmark on page ${b.page}`}
              onClick={() => onRemove(id)}
              className="mr-1 rounded p-1 text-muted-foreground opacity-0 hover:text-foreground group-hover:opacity-100 focus:opacity-100"
            >
              <X className="size-3.5" />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

const TABS: { tab: ContentsTab; label: string; icon: LucideIcon }[] = [
  { tab: 'pages', label: 'Pages', icon: GalleryVerticalEnd },
  { tab: 'search', label: 'Search', icon: Search },
  { tab: 'notes', label: 'Highlights and notes', icon: NotebookPen },
  { tab: 'bookmarks', label: 'Bookmarks', icon: Bookmark },
  { tab: 'cards', label: 'Flashcards', icon: Layers },
];

/** The reader's left column: pages, search, highlights and notes, bookmarks, flashcards. */
export function Contents({
  tab,
  onTab,
  pdf,
  page,
  bookmarks,
  canEdit,
  privateBookmarks,
  overlay,
  query,
  onQuery,
  onGo,
  onRename,
  onRemove,
  read,
  notes,
  cards,
  dueCards,
}: {
  tab: ContentsTab;
  onTab: (tab: ContentsTab) => void;
  pdf: PDFDocumentProxy;
  page: number;
  bookmarks: [string, ReaderBookmark][];
  canEdit: (id: string) => boolean;
  privateBookmarks: Set<string>;
  /** Phones: over the page, full width, instead of beside it. */
  overlay?: boolean;
  query: string;
  onQuery: (q: string) => void;
  onGo: (page: number) => void;
  onRename: (id: string, name: string) => void;
  onRemove: (id: string) => void;
  /** Pages you've read, as ranges. */
  read: string;
  notes: React.ReactNode;
  cards: React.ReactNode;
  dueCards: number;
}) {
  const current = TABS.find((t) => t.tab === tab);
  return (
    <div
      className={cn(
        'flex flex-col',
        overlay ? 'absolute inset-0 z-20 bg-background' : 'w-60 shrink-0 border-r bg-card/60',
      )}
    >
      <div role="tablist" aria-label="Contents" className="flex gap-0.5 border-b p-1">
        {TABS.map(({ tab: t, label, icon: Icon }) => {
          const badge = t === 'cards' ? dueCards : t === 'bookmarks' ? bookmarks.length : 0;
          return (
            <Tooltip key={t}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === t}
                  aria-label={label}
                  onClick={() => onTab(t)}
                  className={cn(
                    'relative flex flex-1 items-center justify-center rounded-md py-1.5 transition-colors [&_svg]:size-4',
                    tab === t
                      ? 'bg-secondary text-secondary-foreground'
                      : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                  )}
                >
                  <Icon />
                  {badge > 0 && (
                    <span className="absolute top-0 right-0.5 min-w-3.5 rounded-full bg-brand px-1 font-medium text-[10px] text-brand-foreground leading-3.5">
                      {badge}
                    </span>
                  )}
                </button>
              </TooltipTrigger>
              <TooltipContent>{label}</TooltipContent>
            </Tooltip>
          );
        })}
      </div>
      <div className="px-3 pt-2 pb-0.5 font-medium text-xs">{current?.label}</div>
      {tab === 'pages' && (
        <Pages
          pdf={pdf}
          page={page}
          bookmarked={new Set(bookmarks.map(([, b]) => b.page))}
          read={read}
          onGo={onGo}
        />
      )}
      {tab === 'search' && <SearchTab pdf={pdf} query={query} onQuery={onQuery} onGo={onGo} />}
      {tab === 'notes' && notes}
      {tab === 'bookmarks' && (
        <Bookmarks
          bookmarks={bookmarks}
          canEdit={canEdit}
          privateIds={privateBookmarks}
          onGo={onGo}
          onRename={onRename}
          onRemove={onRemove}
        />
      )}
      {tab === 'cards' && cards}
    </div>
  );
}
