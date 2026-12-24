'use client';

import { useDevice } from '@excalidraw/excalidraw';
import { ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { LogoMark, Wordmark } from '@/components/logo';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

/** The title stays in the left half of the canvas, clear of sharing controls. */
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
  if (device.editor.isMobile) return null;
  return (
    <div className="pointer-events-auto absolute top-4 left-[3.75rem] z-10 flex h-9 max-w-[min(20rem,calc(50%-4.5rem))] items-center gap-2 rounded-xl border bg-card pr-3 pl-1.5 shadow-xs">
      <Tooltip>
        <TooltipTrigger asChild>
          <Link href={home} aria-label="Mentroo home" className="shrink-0 rounded-md">
            <LogoMark className="size-6" />
          </Link>
        </TooltipTrigger>
        <TooltipContent>Mentroo</TooltipContent>
      </Tooltip>
      <Wordmark className="hidden text-[15px] md:inline" />
      <span className="hidden h-4 w-px shrink-0 bg-border md:block" aria-hidden />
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
