'use client';

import { Check, Cloud, HardDrive, type LucideIcon } from 'lucide-react';
import { toast } from 'sonner';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

const tone = {
  cloud: 'border-cloud/20 bg-cloud/10 text-cloud',
  device: 'border-device/20 bg-device/10 text-device',
};

const places = {
  cloud: { icon: Cloud, label: 'Cloud', hint: 'In your account. Syncs across devices.' },
  device: {
    icon: HardDrive,
    label: 'Device',
    hint: 'Only in this browser. Back up before clearing site data.',
  },
};

/** Dashboard badges describe storage location, not the sync state of an open document. */
export function PlaceIcon({ place }: { place: keyof typeof places }) {
  const { icon: Icon, label, hint } = places[place];
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          role="img"
          data-storage={place}
          aria-label={`${label}. ${hint}`}
          className={cn(
            'relative inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-1 font-medium text-[11px] leading-none',
            tone[place],
          )}
        >
          <Icon className={cn('size-3.5', place === 'cloud' && 'fill-current')} aria-hidden />
          {label}
        </span>
      </TooltipTrigger>
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  );
}

type StatusProps = {
  icon: LucideIcon;
  label: string;
  hint: string;
  state: keyof typeof tone | 'pending' | 'error';
  retry?: () => void;
};

export function StorageStatus({ icon: Icon, label, hint, state, retry }: StatusProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          data-storage={state}
          aria-label={retry ? `${label} · Retry` : label}
          aria-description={hint}
          className={cn(
            'relative inline-flex h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl border bg-card px-2 whitespace-nowrap font-medium text-xs shadow-xs outline-none transition-colors hover:border-current/40 focus-visible:ring-2 focus-visible:ring-ring sm:h-9 lg:min-w-24 lg:px-3',
            state === 'cloud' &&
              'border-cloud/20 bg-[color-mix(in_oklab,var(--card),var(--cloud)_8%)] text-cloud',
            state === 'device' &&
              'border-device/20 bg-[color-mix(in_oklab,var(--card),var(--device)_8%)] text-device',
            state === 'error' && 'border-destructive/30 text-destructive',
          )}
          onClick={() => {
            retry?.();
            if (window.matchMedia('(pointer: coarse), (max-width: 1023px)').matches)
              toast.message(label, {
                id: 'board-status',
                description: retry ? 'Retrying image transfer…' : hint,
              });
          }}
        >
          <span className="relative grid size-5 place-items-center" aria-hidden>
            <Icon
              className={cn('size-5', {
                'fill-current': state === 'cloud',
                'text-muted-foreground motion-safe:animate-pulse': state === 'pending',
              })}
              strokeWidth={2}
            />
            {state === 'cloud' && (
              <Check className="absolute top-1.5 size-2.5 text-card" strokeWidth={3.5} />
            )}
          </span>
          <span role="status" className="max-lg:sr-only">
            {label}
          </span>
          {retry && <span className="hidden underline lg:inline">Retry</span>}
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={6} collisionPadding={12}>
        {hint}
      </TooltipContent>
    </Tooltip>
  );
}
