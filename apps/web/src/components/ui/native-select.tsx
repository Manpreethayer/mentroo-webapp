import { ChevronDown } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/** Keep the platform picker and keyboard behavior. Layout classes size the wrapper. */
export function NativeSelect({
  className,
  ...props
}: Omit<ComponentProps<'select'>, 'multiple' | 'size'>) {
  return (
    <div
      data-slot="native-select-wrapper"
      className={cn(
        'relative inline-flex w-fit min-w-0 max-w-full has-disabled:opacity-50',
        className,
      )}
    >
      <select
        data-slot="native-select"
        className="h-11 w-full min-w-0 cursor-pointer appearance-none truncate rounded-xl border border-input bg-background py-1 pr-9 pl-3 text-base text-foreground transition-colors outline-none enabled:hover:border-ring focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed md:text-sm forced-colors:appearance-auto forced-colors:pr-3"
        {...props}
      />
      <ChevronDown
        data-slot="native-select-icon"
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground forced-colors:hidden"
      />
    </div>
  );
}
