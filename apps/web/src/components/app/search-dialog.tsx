'use client';

import type { BoardSummary } from '@mentroo/shared';
import { Search, Users } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { PlaceIcon } from '@/components/books/book-cover';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { api } from '@/lib/api';
import { listBoards } from '@/lib/local/store';
import { cn } from '@/lib/utils';

type Hit = Pick<BoardSummary, 'id' | 'title' | 'ownerName'> & {
  shared: boolean;
  /** Kept on this device. */
  device?: boolean;
};

/**
 * Find a board by name: on this device, yours, or shared with you (signed out, this device's).
 * Arrow keys and Enter, or click.
 */
export function SearchDialog({
  open,
  onOpenChange,
  signedIn,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** With an account: its boards too. */
  signedIn: boolean;
}) {
  const router = useRouter();
  const me = signedIn;
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [active, setActive] = useState(0);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    // Wait for a pause in typing; an empty box shows your recent boards.
    const timer = window.setTimeout(async () => {
      const needle = q.trim().toLowerCase();
      const here = (await listBoards().catch(() => []))
        .filter((b) => b.title.toLowerCase().includes(needle))
        .slice(0, me ? 4 : 12)
        .map(
          (b): Hit => ({ id: b.id, title: b.title, ownerName: null, shared: false, device: true }),
        );
      let cloud: Hit[] = [];
      if (me)
        try {
          const [own, shared] = await Promise.all([
            api.boards({ q, limit: 8 }),
            api.boards({ q, scope: 'shared', limit: q ? 8 : 4 }),
          ]);
          cloud = [
            ...own.items.map((b) => ({ ...b, shared: false })),
            ...shared.items.map((b) => ({ ...b, shared: true })),
          ];
        } catch {
          // Offline: this device's boards still show.
        }
      if (cancelled) return;
      setHits([...here, ...cloud]);
      setActive(0);
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [q, open, me]);

  useEffect(() => {
    if (!open) {
      setQ('');
      setHits(null);
    }
  }, [open]);

  const go = (hit: Hit | undefined) => {
    if (!hit) return;
    onOpenChange(false);
    if (hit.device) window.location.assign(`/local/board?id=${hit.id}`);
    else router.push(`/b/${hit.id}`);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="top-[20%] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-lg">
        <DialogTitle className="sr-only">Search boards</DialogTitle>
        <div className="flex items-center gap-2 border-b px-3">
          <Search className="size-4 shrink-0 text-muted-foreground" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActive((i) => Math.min(i + 1, (hits?.length ?? 1) - 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActive((i) => Math.max(i - 1, 0));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                go(hits?.[active]);
              }
            }}
            placeholder="Search boards"
            aria-label="Search boards"
            className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            autoFocus
          />
        </div>
        <div className="max-h-80 overflow-y-auto p-1.5" role="listbox" aria-label="Boards">
          {hits === null ? (
            <div className="flex justify-center p-6">
              <Spinner />
            </div>
          ) : hits.length === 0 ? (
            <p className="p-6 text-center text-muted-foreground text-sm">
              {q ? `No boards called “${q}”.` : 'No boards yet.'}
            </p>
          ) : (
            <>
              {!q && <p className="px-2 pt-1 pb-1.5 text-muted-foreground text-xs">Recent</p>}
              {hits.map((h, i) => (
                <button
                  key={`${h.device ? 'device' : h.shared}-${h.id}`}
                  type="button"
                  role="option"
                  aria-selected={i === active}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => go(h)}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-md px-2 py-2 text-left text-sm',
                    i === active && 'bg-accent text-accent-foreground',
                  )}
                >
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-secondary font-medium text-secondary-foreground text-xs">
                    {h.title.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{h.title}</span>
                  {h.device && <PlaceIcon place="device" />}
                  {h.shared && (
                    <span className="flex shrink-0 items-center gap-1 text-muted-foreground text-xs">
                      <Users className="size-3.5" /> {h.ownerName}
                    </span>
                  )}
                </button>
              ))}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
