'use client';

import { ChevronLeft, ChevronRight, Eye, Presentation, X } from 'lucide-react';
import { useEffect, useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { PresenceSnapshot, PresenceSync } from '@/lib/presence';

const EMPTY: PresenceSnapshot = { presenting: null, presenter: null };

export function usePresence(presence: PresenceSync | null): PresenceSnapshot {
  return useSyncExternalStore(
    presence?.subscribe ?? (() => () => {}),
    () => presence?.snapshot ?? EMPTY,
    () => EMPTY,
  );
}

/** The host's "Present" button in the top bar. Hidden while presenting (the bar takes over). */
export function PresentButton({
  presence,
  snapshot,
}: {
  presence: PresenceSync | null;
  snapshot: PresenceSnapshot;
}) {
  if (!presence || snapshot.presenting) return null;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="outline"
          className="h-9 max-sm:size-11"
          aria-label="Present"
          onClick={() => presence.present()}
        >
          <Presentation /> <span className="hidden lg:inline">Present</span>
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        Present: everyone follows your view, and frames (F) become slides
      </TooltipContent>
    </Tooltip>
  );
}

const editing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

/** Bottom bar while presenting (host) or while someone else presents (everyone else). */
export function PresentBar({
  presence,
  snapshot,
  hasSelection,
}: {
  presence: PresenceSync | null;
  snapshot: PresenceSnapshot;
  /** Arrow keys move selected shapes, so they only change slides when nothing is selected. */
  hasSelection: () => boolean;
}) {
  const presenting = snapshot.presenting;

  useEffect(() => {
    if (!presence || !presenting) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || editing(e.target)) return;
      const nextKey = e.key === 'PageDown' || (e.key === 'ArrowRight' && !hasSelection());
      const prevKey = e.key === 'PageUp' || (e.key === 'ArrowLeft' && !hasSelection());
      if (!nextKey && !prevKey) return;
      e.preventDefault();
      e.stopPropagation();
      if (nextKey) presence.next();
      else presence.prev();
    };
    // Capture: before Excalidraw handles the key.
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [presence, presenting, hasSelection]);

  if (!presence) return null;

  if (presenting) {
    const { slide, total } = presenting;
    return (
      <Bar>
        <span className="flex items-center gap-2 px-2 font-medium">
          <span className="size-2 animate-pulse rounded-full bg-destructive" />
          Presenting
        </span>
        {total > 0 ? (
          <>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Previous slide"
              disabled={slide === 0}
              onClick={() => presence.prev()}
            >
              <ChevronLeft />
            </Button>
            <span className="min-w-12 text-center tabular-nums">
              {slide + 1} / {total}
            </span>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Next slide"
              disabled={slide >= total - 1}
              onClick={() => presence.next()}
            >
              <ChevronRight />
            </Button>
          </>
        ) : (
          <span className="hidden px-1 text-muted-foreground sm:inline">
            Everyone follows your view. Draw frames (F) to make slides.
          </span>
        )}
        <Button variant="secondary" size="sm" onClick={() => presence.stopPresenting()}>
          <X /> Stop
        </Button>
      </Bar>
    );
  }

  const presenter = snapshot.presenter;
  if (!presenter) return null;
  return (
    <Bar>
      <span className="flex items-center gap-2 px-2">
        <Presentation className="size-4 text-brand" />
        <span>
          <span className="font-medium">{presenter.name}</span> is presenting
          {presenter.total > 0 && (
            <span className="text-muted-foreground tabular-nums">
              {' '}
              · {presenter.slide + 1} / {presenter.total}
            </span>
          )}
        </span>
      </span>
      {!presenter.following && (
        <Button size="sm" onClick={() => presence.followPresenter()}>
          <Eye /> Follow
        </Button>
      )}
    </Bar>
  );
}

function Bar({ children }: { children: React.ReactNode }) {
  return (
    <div className="-translate-x-1/2 pointer-events-auto absolute bottom-[11.5rem] left-1/2 max-w-[calc(100vw-1.5rem)] min-[1180px]:bottom-24 z-10 flex h-11 items-center gap-1 rounded-xl border bg-card px-1.5 text-sm shadow-lg">
      {children}
    </div>
  );
}
