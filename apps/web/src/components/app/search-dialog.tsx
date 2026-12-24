'use client';

import type { BoardSummary } from '@mentroo/shared';
import { LIMITS, truncateText } from '@mentroo/shared/constants';
import { FolderOpen, Search, Users } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { PlaceIcon } from '@/components/storage-badge';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { LimitedInput } from '@/components/ui/limited-input';
import { Spinner } from '@/components/ui/spinner';
import { api } from '@/lib/api';
import { collectionPath } from '@/lib/collections';
import { listBoards, listCollections } from '@/lib/local/store';
import { cn } from '@/lib/utils';

type Hit = Pick<BoardSummary, 'id' | 'title' | 'ownerName'> & {
  shared: boolean;
  /** Kept on this device. */
  device?: boolean;
  folder?: boolean;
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
  const [folders, setFolders] = useState<Hit[]>([]);
  useEffect(() => {
    if (!open) return;
    let active = true;
    void Promise.all([
      listCollections().catch(() => []),
      me ? api.collections().catch(() => []) : [],
    ]).then(([local, remote]) => {
      if (active)
        setFolders([
          ...local.map((c) => ({
            id: c.id,
            title: c.title,
            folder: true,
            device: true,
            ownerName: null,
            shared: false,
          })),
          ...remote.map((c) => ({
            id: c.id,
            title: c.title,
            folder: true,
            shared: !c.owner,
            ownerName: c.owner ? null : c.ownerName,
          })),
        ]);
    });
    return () => {
      active = false;
    };
  }, [open, me]);
  const results = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (hits?.[active])
      results.current
        ?.querySelector('[aria-selected="true"]')
        ?.scrollIntoView({ block: 'nearest' });
  }, [active, hits]);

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
      setHits([
        ...(needle
          ? folders.filter((f) => f.title.toLowerCase().includes(needle)).slice(0, 6)
          : []),
        ...here,
        ...cloud,
      ]);
      setActive(0);
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [q, open, me, folders]);

  useEffect(() => {
    if (!open) {
      setQ('');
      setHits(null);
    }
  }, [open]);

  const go = (hit: Hit | undefined) => {
    if (!hit) return;
    onOpenChange(false);
    if (hit.folder) window.location.assign(collectionPath(hit.id, hit.device));
    else if (hit.device) window.location.assign(`/local/board?id=${hit.id}`);
    else router.push(`/b/${hit.id}`);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="top-[8%] translate-y-0 sm:top-[20%] gap-0 overflow-hidden p-0 sm:max-w-lg">
        <DialogTitle className="sr-only">Search boards</DialogTitle>
        <div className="flex items-center gap-2 border-b px-3">
          <Search className="size-4 shrink-0 text-muted-foreground" />
          <LimitedInput
            limit={LIMITS.search}
            value={q}
            onValueChange={(value) => {
              setQ(value);
              setHits(null);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActive((i) => Math.min(i + 1, (hits?.length || 1) - 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActive((i) => Math.max(i - 1, 0));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                go(hits?.[active]);
              }
            }}
            placeholder="Search boards and collections"
            aria-label="Search boards"
            wrapperClassName="mr-7 flex-1"
            className="h-14 border-0 bg-transparent px-0 text-base shadow-none focus-visible:ring-0"
            autoFocus
          />
        </div>
        <div
          className="max-h-[min(45dvh,20rem)] overflow-y-auto p-1.5"
          ref={results}
          role="listbox"
          aria-label="Boards"
        >
          {hits === null ? (
            <div className="flex justify-center p-6">
              <Spinner />
            </div>
          ) : hits.length === 0 ? (
            <p className="p-6 text-center text-muted-foreground text-sm [overflow-wrap:anywhere]">
              {q ? `No boards or collections called “${q}”.` : 'No boards yet.'}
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
                    {h.folder ? (
                      <FolderOpen className="size-4" aria-label="Collection" />
                    ) : (
                      truncateText(h.title, 1).toUpperCase()
                    )}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{h.title}</span>
                  {!h.shared && <PlaceIcon place={h.device ? 'device' : 'cloud'} />}
                  {h.shared && (
                    <span className="flex min-w-0 max-w-[40%] items-center gap-1 text-muted-foreground text-xs">
                      <Users className="size-3.5 shrink-0" />
                      <span className="truncate">{h.ownerName}</span>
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
