'use client';

import type { Me, RecentItem } from '@mentroo/shared';
import {
  ArchiveRestore,
  BookOpen,
  ChevronRight,
  ChevronsUpDown,
  DownloadCloud,
  FileText,
  LayoutList,
  LogIn,
  LogOut,
  type LucideIcon,
  Monitor,
  MonitorDown,
  Moon,
  PenLine,
  PlayCircle,
  Plus,
  Search,
  Sun,
  Trash2,
  UserRound,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import { useCallback, useEffect, useState } from 'react';
import { useBackup } from '@/components/local/backup';
import { useInstall } from '@/components/local/offline';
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
import { forgetMe } from '@/hooks/use-me';
import { api } from '@/lib/api';
import { listBoards, listBooks, onLocalChange } from '@/lib/local/store';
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
  { href: '/dashboard/books', label: 'Library', icon: BookOpen },
  { href: '/dashboard/replays', label: 'Recordings', icon: PlayCircle },
  { href: '/dashboard/shared', label: 'Shared with me', icon: Users },
  { href: '/dashboard/deleted', label: 'Deleted', icon: Trash2 },
];

/**
 * Mentroo's sidebar, the same signed in or not. In the app it sits beside the page (a sheet on
 * phones); on a board it opens as a sheet over the canvas, with the board's own items in
 * `children`. Signed out (`me` null) it shows what's on this device; guests on someone's board
 * (signed in without an account) see only that board's items.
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
  me: Me | null;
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
  const account = Boolean(me && !me.isGuest);
  // The whole app: with an account, or signed out (what's on this device).
  const app = account || !me;
  return (
    <div className="flex h-full min-h-0 flex-col gap-1 p-3">
      {header ?? (
        <Link
          href={app ? '/dashboard' : '/'}
          onClick={onNavigate}
          className="mb-2 flex items-center gap-2 rounded-md px-1.5 py-1"
        >
          <LogoMark className="size-6" />
          <Wordmark className="text-base" />
        </Link>
      )}

      {app && onNewBoard && (
        <Button onClick={onNewBoard} className="mb-1 justify-start">
          <Plus /> New board
        </Button>
      )}
      {app && onSearch && (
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
        {app &&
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
        {app && <Recents current={pathname} onNavigate={onNavigate} account={account} />}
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
 * What you opened lately, boards and PDFs together, newest first (up to 50; the Boards and
 * Library pages have the rest). Folds away to leave the sidebar quiet.
 */
type Recent = Omit<RecentItem, 'at'> & { at: number };

function Recents({
  current,
  onNavigate,
  account,
}: {
  current: string;
  onNavigate?: () => void;
  account: boolean;
}) {
  const [cloud, setCloud] = useState<Recent[] | null>(account ? null : []);
  const [device, setDevice] = useState<Recent[]>([]);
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
    if (!account) return;
    api.recents().then(
      (all) => !cancelled && setCloud(all.map((r) => ({ ...r, at: Date.parse(r.at) }))),
      () => !cancelled && setCloud([]),
    );
    return () => {
      cancelled = true;
    };
  }, [version, current, account]);

  // What's on this device, by when it was last used.
  useEffect(() => {
    const load = () =>
      void Promise.all([listBoards(), listBooks()]).then(
        ([boards, books]) =>
          setDevice([
            ...boards.map(
              (b): Recent => ({
                kind: 'board',
                id: b.id,
                title: b.title,
                href: `/local/board?id=${b.id}`,
                at: b.updatedAt,
                ownerName: null,
              }),
            ),
            ...books.map(
              (b): Recent => ({
                kind: 'book',
                id: b.id,
                title: b.name,
                href: `/local/book?id=${b.id}`,
                at: b.openedAt,
                ownerName: null,
              }),
            ),
          ]),
        () => setDevice([]),
      );
    load();
    return onLocalChange(load);
  }, []);

  if (cloud === null) return null;
  const items = [...cloud, ...device].sort((a, b) => b.at - a.at).slice(0, 50);
  if (!items.length) return null;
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
          const book = r.kind === 'book';
          const Icon = book ? FileText : PenLine;
          return (
            <Link
              key={`${r.kind}:${r.id}`}
              href={r.href}
              onClick={onNavigate}
              aria-current={current === r.href ? 'page' : undefined}
              title={r.ownerName ? `${r.title} · ${r.ownerName}’s` : r.title}
              className={itemClass(current === r.href)}
            >
              <span className="min-w-0 flex-1 truncate">{r.title}</span>
              <span
                className={cn(
                  'flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 font-medium text-[10px] uppercase tracking-wide [&_svg]:size-3',
                  book ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300' : 'bg-brand/15 text-brand',
                )}
              >
                <Icon aria-hidden />
                {book ? 'PDF' : 'Board'}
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

/**
 * You, at the foot of the sidebar: theme, backing up this device and installing the app, and
 * signing in or out.
 */
function AccountMenu({ me }: { me: Me | null }) {
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const [deleting, setDeleting] = useState(false);
  const backup = useBackup();
  const install = useInstall();
  const account = me && !me.isGuest ? me : null;
  const name = account ? account.displayName : me ? 'Guest' : 'Not signed in';
  const signIn = () => router.push(`/login?next=${encodeURIComponent(location.pathname)}`);
  return (
    <>
      {backup.input}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="mt-2 flex items-center gap-2 rounded-md border-t px-1.5 pt-3 pb-1 text-left text-sm transition-colors hover:bg-accent"
          >
            <Avatar className="size-7">
              <AvatarFallback className="bg-secondary text-secondary-foreground text-xs">
                {account ? (
                  account.displayName.slice(0, 1).toUpperCase()
                ) : (
                  <UserRound className="size-4" />
                )}
              </AvatarFallback>
            </Avatar>
            <span className="min-w-0 flex-1 truncate">{name}</span>
            <ChevronsUpDown className="size-4 text-muted-foreground" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start" className="w-60">
          {account ? (
            <DropdownMenuLabel className="font-normal">
              <div className="font-medium">{account.displayName}</div>
              {account.email && (
                <div className="truncate text-muted-foreground text-xs">{account.email}</div>
              )}
            </DropdownMenuLabel>
          ) : (
            <>
              <DropdownMenuLabel className="font-normal text-muted-foreground text-xs">
                Your boards and PDFs are on this device. Sign in to share and sync them.
              </DropdownMenuLabel>
              <DropdownMenuItem onSelect={signIn}>
                <LogIn /> Sign in
              </DropdownMenuItem>
            </>
          )}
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
          <DropdownMenuItem disabled={backup.busy !== null} onSelect={() => void backup.backUp()}>
            <DownloadCloud /> Back up this device
          </DropdownMenuItem>
          <DropdownMenuItem disabled={backup.busy !== null} onSelect={backup.restore}>
            <ArchiveRestore /> Restore a backup
          </DropdownMenuItem>
          {install && (
            <DropdownMenuItem onSelect={() => void install()}>
              <MonitorDown /> Install app
            </DropdownMenuItem>
          )}
          {account && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={async () => {
                  await supabase().auth.signOut();
                  forgetMe();
                  await clearLocalBoards();
                  router.replace('/');
                }}
              >
                <LogOut /> Sign out
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(true)}>
                <Trash2 /> Delete account
              </DropdownMenuItem>
            </>
          )}
          {me?.isGuest && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={signIn}>
                <LogIn /> Sign in
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <DeleteAccountDialog open={deleting} onOpenChange={setDeleting} />
    </>
  );
}
