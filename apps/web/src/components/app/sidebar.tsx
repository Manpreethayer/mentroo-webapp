'use client';

import type { Me, RecentItem } from '@mentroo/shared';
import {
  BookOpen,
  ChevronRight,
  ChevronsUpDown,
  HardDrive,
  LayoutList,
  LogOut,
  type LucideIcon,
  Monitor,
  Moon,
  PenLine,
  PlayCircle,
  Plus,
  Search,
  Sun,
  Trash2,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import { useCallback, useEffect, useState } from 'react';
import { LogoMark, Wordmark } from '@/components/logo';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { api } from '@/lib/api';
import { clearLocalBoards } from '@/lib/local-boards';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import { DeleteAccountDialog } from './delete-account-dialog';

/* ---------------------------------------------------------------- board list changes */

const CHANGED = 'mentroo:boards-changed';

/** Tell every board list on the page (the sidebar's Recent, the main list) to refresh. */
export const boardsChanged = () => window.dispatchEvent(new Event(CHANGED));

export function useBoardsChanged(onChange: () => void) {
  useEffect(() => {
    window.addEventListener(CHANGED, onChange);
    return () => window.removeEventListener(CHANGED, onChange);
  }, [onChange]);
}

/* ---------------------------------------------------------------- the sidebar */

const NAV: { href: string; label: string; icon: LucideIcon }[] = [
  { href: '/dashboard', label: 'Boards', icon: LayoutList },
  { href: '/dashboard/books', label: 'Books', icon: BookOpen },
  { href: '/dashboard/replays', label: 'Recordings', icon: PlayCircle },
  { href: '/dashboard/shared', label: 'Shared with me', icon: Users },
  { href: '/dashboard/deleted', label: 'Deleted', icon: Trash2 },
  { href: '/local', label: 'On this device', icon: HardDrive },
];

/**
 * Mentroo's sidebar. On the dashboard it sits beside the page (a sheet on phones); on a board it
 * opens as a sheet over the canvas, with the board's own items in `children`. Guests (no
 * account) only see what applies to them.
 */
export function SidebarContent({
  me,
  onNewBoard,
  onSearch,
  onNavigate,
  header,
  searchShortcut = true,
  children,
}: {
  me: Me;
  onNewBoard?: () => void;
  onSearch?: () => void;
  /** Called on any link: a sheet closes itself. */
  onNavigate?: () => void;
  /** Replaces the logo row (a sheet puts its close button there). */
  header?: React.ReactNode;
  /** Show ⌘K beside Search (not on a board, where ⌘K adds a link). */
  searchShortcut?: boolean;
  children?: React.ReactNode;
}) {
  const pathname = usePathname();
  const account = !me.isGuest;
  return (
    <div className="flex h-full min-h-0 flex-col gap-1 p-3">
      {header ?? (
        <Link
          href={account ? '/dashboard' : '/'}
          onClick={onNavigate}
          className="mb-2 flex items-center gap-2 rounded-md px-1.5 py-1"
        >
          <LogoMark className="size-6" />
          <Wordmark className="text-base" />
        </Link>
      )}

      {account && onNewBoard && (
        <Button onClick={onNewBoard} className="mb-1 justify-start">
          <Plus /> New board
        </Button>
      )}
      {account && onSearch && (
        <button
          type="button"
          onClick={onSearch}
          className="mb-2 flex h-9 items-center gap-2 rounded-md border bg-background px-2.5 text-muted-foreground text-sm transition-colors hover:bg-accent hover:text-foreground"
        >
          <Search className="size-4" /> Search boards
          {searchShortcut && (
            <kbd className="ml-auto hidden rounded border bg-muted px-1.5 font-sans text-[11px] md:inline">
              ⌘K
            </kbd>
          )}
        </button>
      )}

      <nav className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto" aria-label="Mentroo">
        {children}
        {account &&
          NAV.map(({ href, label, icon: Icon }) => (
            <NavLink
              key={href}
              href={href}
              active={pathname === href}
              onClick={onNavigate}
              icon={<Icon />}
            >
              {label}
            </NavLink>
          ))}
        {account && <Recents current={pathname} onNavigate={onNavigate} />}
      </nav>

      <AccountMenu me={me} />
    </div>
  );
}

const itemClass = (active?: boolean) =>
  cn(
    'flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm transition-colors [&_svg]:size-4 [&_svg]:shrink-0',
    active
      ? 'bg-secondary font-medium text-secondary-foreground'
      : 'text-muted-foreground hover:bg-accent hover:text-foreground',
  );

export function NavLink({
  href,
  active,
  icon,
  onClick,
  children,
}: {
  href: string;
  active?: boolean;
  icon?: React.ReactNode;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={itemClass(active)}
    >
      {icon}
      <span className="truncate">{children}</span>
    </Link>
  );
}

/** A sidebar row that does something (the board sheet's actions). */
export function NavButton({
  icon,
  onClick,
  destructive,
  children,
}: {
  icon?: React.ReactNode;
  onClick: () => void;
  destructive?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(itemClass(), destructive && 'hover:text-destructive')}
    >
      {icon}
      <span className="truncate">{children}</span>
    </button>
  );
}

export function NavHeading({ children }: { children: React.ReactNode }) {
  return <div className="mt-3 mb-0.5 px-2 text-muted-foreground text-xs">{children}</div>;
}

const RECENT_OPEN = 'mentroo:recents-open';

/**
 * What you opened lately, boards and books together, newest first (up to 50; the Boards and
 * Books pages have the rest). Folds away to leave the sidebar quiet.
 */
function Recents({ current, onNavigate }: { current: string; onNavigate?: () => void }) {
  const [items, setItems] = useState<RecentItem[] | null>(null);
  const [version, setVersion] = useState(0);
  const [open, setOpen] = useState(true);
  useEffect(() => {
    if (localStorage.getItem(RECENT_OPEN) === 'false') setOpen(false);
  }, []);
  const toggle = () =>
    setOpen((o) => {
      try {
        localStorage.setItem(RECENT_OPEN, String(!o));
      } catch {}
      return !o;
    });
  useBoardsChanged(useCallback(() => setVersion((v) => v + 1), []));

  useEffect(() => {
    let cancelled = false;
    // `version` and `current` only trigger the refetch: what you just opened moves to the top.
    void version;
    void current;
    api.recents().then(
      (all) => !cancelled && setItems(all),
      () => !cancelled && setItems([]),
    );
    return () => {
      cancelled = true;
    };
  }, [version, current]);

  if (!items?.length) return null;
  return (
    <>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="mt-3 mb-0.5 flex items-center gap-1 rounded px-2 text-left text-muted-foreground text-xs hover:text-foreground"
      >
        Recent
        <ChevronRight className={cn('size-3 transition-transform', open && 'rotate-90')} />
      </button>
      {open &&
        items.map((r) => {
          const Icon = r.kind === 'book' ? BookOpen : PenLine;
          const label = r.kind === 'book' ? 'Book' : 'Board';
          return (
            <Link
              key={`${r.kind}:${r.id}`}
              href={r.href}
              onClick={onNavigate}
              aria-current={current === r.href ? 'page' : undefined}
              title={r.ownerName ? `${r.title} · ${r.ownerName}’s` : r.title}
              className={itemClass(current === r.href)}
            >
              <Icon className="opacity-70" />
              <span className="min-w-0 flex-1 truncate">{r.title}</span>
              <span className="shrink-0 rounded bg-muted px-1 text-[10px] text-muted-foreground uppercase tracking-wide">
                {label}
              </span>
            </Link>
          );
        })}
    </>
  );
}

const THEMES = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
] as const;

/** You, at the foot of the sidebar: theme and sign out (or sign in, for guests). */
function AccountMenu({ me }: { me: Me }) {
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const [deleting, setDeleting] = useState(false);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="mt-2 flex items-center gap-2 rounded-md border-t px-1.5 pt-3 pb-1 text-left text-sm transition-colors hover:bg-accent"
          >
            <Avatar className="size-7">
              <AvatarFallback className="bg-secondary text-secondary-foreground text-xs">
                {me.displayName.slice(0, 1).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <span className="min-w-0 flex-1 truncate">{me.isGuest ? 'Guest' : me.displayName}</span>
            <ChevronsUpDown className="size-4 text-muted-foreground" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start" className="w-60">
          <DropdownMenuLabel className="font-normal">
            <div className="font-medium">{me.isGuest ? 'Guest' : me.displayName}</div>
            {me.email && <div className="truncate text-muted-foreground text-xs">{me.email}</div>}
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Sun className="dark:hidden" />
              <Moon className="hidden dark:block" /> Theme
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuRadioGroup value={theme} onValueChange={setTheme}>
                {THEMES.map(({ value, label, icon: Icon }) => (
                  <DropdownMenuRadioItem key={value} value={value}>
                    <Icon /> {label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSeparator />
          {me.isGuest ? (
            <DropdownMenuItem
              onSelect={() => router.push(`/login?next=${encodeURIComponent(location.pathname)}`)}
            >
              <LogOut className="rotate-180" /> Sign in
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem
              onSelect={async () => {
                await supabase().auth.signOut();
                await clearLocalBoards();
                router.replace('/');
              }}
            >
              <LogOut /> Sign out
            </DropdownMenuItem>
          )}
          {!me.isGuest && (
            <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(true)}>
              <Trash2 /> Delete account
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <DeleteAccountDialog open={deleting} onOpenChange={setDeleting} />
    </>
  );
}
