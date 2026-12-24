import type { BoardScope } from '@mentroo/shared';
import { LayoutDashboard, type LucideIcon, Trash2, Users } from 'lucide-react';
import Link from 'next/link';
import { cn } from '@/lib/utils';

export const boardViews: { scope: BoardScope; href: string; label: string; icon: LucideIcon }[] = [
  { scope: 'owned', href: '/dashboard', label: 'My boards', icon: LayoutDashboard },
  { scope: 'shared', href: '/dashboard/shared', label: 'Shared with me', icon: Users },
  { scope: 'deleted', href: '/dashboard/deleted', label: 'Deleted', icon: Trash2 },
];

// These are page links so each view works with Back, bookmarks and the offline cache.
export function BoardViews({ scope }: { scope: BoardScope }) {
  return (
    <nav
      aria-label="Board views"
      className="mb-6 flex justify-between gap-1 border-b sm:mb-7 sm:justify-start sm:gap-7"
    >
      {boardViews.map(({ scope: view, href, label, icon: Icon }) => (
        <Link
          key={view}
          href={href}
          aria-current={scope === view ? 'page' : undefined}
          className={cn(
            'relative inline-flex min-h-12 items-center gap-2 rounded-t-lg px-1 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring min-[365px]:text-sm sm:px-2',
            scope === view
              ? 'text-foreground after:absolute after:inset-x-0 after:-bottom-px after:h-[3px] after:rounded-full after:bg-brand'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <Icon
            aria-hidden
            className={cn('hidden size-4 min-[430px]:block', scope === view && 'text-brand')}
          />
          {label}
        </Link>
      ))}
    </nav>
  );
}
