'use client';

import { useDevice } from '@excalidraw/excalidraw';
import { ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { LogoMark, Wordmark } from '@/components/logo';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

/** Where the badge starts (right of Excalidraw's menu button) and the gap it keeps. */
const LEFT = 60;
const GAP = 12;
/** Below this there's no room for more than the mark; below MARK_ONLY, not even that. */
const WITH_WORD = 230;
const MARK_ONLY = 40;

/**
 * Mentroo's mark and the board's name, top left beside Excalidraw's menu button. Excalidraw
 * moves its toolbar depending on what else is in the top bar, so the badge measures where the
 * toolbar starts and fits into the space left: mark, word and name; mark and name; or nothing
 * (then the mark sits in our row of controls instead). Rendered as a child of <Excalidraw> so
 * it knows the phone layout.
 */
export function BoardBrand({
  title,
  home,
  menu,
}: {
  title: string;
  home: string;
  /** Wraps the board's name in its menu (the name is the button that opens it). */
  menu?: (trigger: React.ReactElement) => React.ReactNode;
}) {
  const device = useDevice();
  const [room, setRoom] = useState<number | null>(null);

  useEffect(() => {
    if (device.editor.isMobile) return;
    const measure = () => {
      // Looked up each time: Excalidraw removes the toolbar in view-only mode and makes a new
      // one when drawing is turned back on. With no toolbar, the left half is free.
      // (Our own dock replaces it on boards; a hidden toolbar has no boxes.)
      const toolbar = document.querySelector('.excalidraw .App-toolbar');
      const left = toolbar?.getClientRects().length
        ? toolbar.getBoundingClientRect().left
        : Math.min(LEFT + 320, window.innerWidth / 2);
      setRoom(Math.floor(left - LEFT - GAP));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(document.body);
    // The toolbar can shift when the controls beside it change width (a session starts).
    const id = window.setInterval(measure, 1000);
    return () => {
      ro.disconnect();
      window.clearInterval(id);
    };
  }, [device.editor.isMobile]);

  if (device.editor.isMobile || room === null || room < MARK_ONLY) return null;
  return (
    <div
      className="pointer-events-auto absolute top-4 z-10 flex h-9 items-center gap-2 rounded-lg border bg-card pr-3 pl-1.5 shadow-xs"
      style={{ left: LEFT, maxWidth: room }}
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <Link href={home} aria-label="Mentroo home" className="shrink-0 rounded-md">
            <LogoMark className="size-6" />
          </Link>
        </TooltipTrigger>
        <TooltipContent>Mentroo</TooltipContent>
      </Tooltip>
      {room >= WITH_WORD && (
        <>
          <Wordmark className="text-[15px]" />
          <span className="h-4 w-px shrink-0 bg-border" aria-hidden />
        </>
      )}
      {menu ? (
        menu(
          <button
            type="button"
            aria-label={`${title}: board menu`}
            className="-my-1 -mr-1.5 flex min-w-0 items-center gap-1 rounded-md py-1 pr-1.5 pl-1 text-muted-foreground text-sm transition-colors hover:bg-accent hover:text-foreground aria-expanded:bg-accent aria-expanded:text-foreground"
          >
            <span className="truncate">{title}</span>
            <ChevronDown className="size-3.5 shrink-0" />
          </button>,
        )
      ) : (
        <span className="truncate text-muted-foreground text-sm" title={title}>
          {title}
        </span>
      )}
    </div>
  );
}

/** The mark alone, in our row of controls where the badge doesn't fit (phones, tablets). */
export function BoardMark({ home, className }: { home: string; className?: string }) {
  return (
    <Link
      href={home}
      aria-label="Mentroo home"
      className={cn(
        'inline-flex size-9 shrink-0 items-center justify-center rounded-lg border bg-card shadow-xs',
        className,
      )}
    >
      <LogoMark className="size-6" />
    </Link>
  );
}
