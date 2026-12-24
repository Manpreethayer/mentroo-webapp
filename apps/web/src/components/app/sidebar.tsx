'use client';

import type { Me, RecentItem } from '@mentroo/shared';
import { FEATURES, LIMITS, truncateText } from '@mentroo/shared/constants';
import {
  BookOpen,
  ChevronRight,
  ChevronsUpDown,
  Cloud,
  ContactRound,
  FileText,
  FolderOpen,
  HardDrive,
  LayoutList,
  LogIn,
  LogOut,
  type LucideIcon,
  MonitorDown,
  PlayCircle,
  Plus,
  Search,
  Settings,
  UserRound,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/local/dialogs';
import { useInstall } from '@/components/local/offline';
import { LogoMark, Wordmark } from '@/components/logo';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { forgetMe } from '@/hooks/use-me';
import { useOnline } from '@/hooks/use-online';
import { api } from '@/lib/api';
import { listBoardMetadata, listBooks, onLocalChange } from '@/lib/local/store';
import { clearLocalBoards, pendingBoard } from '@/lib/local-boards';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import { AccountSettings } from './account-settings';
import { BoardActionsMenu } from './board-actions-menu';
import { useBoardsChanged } from './board-events';
import { boardViews } from './board-views';

/* ---------------------------------------------------------------- the sidebar */

const NAV: { href: string; label: string; icon: LucideIcon }[] = [
  { href: '/dashboard', label: 'Boards', icon: LayoutList },
  { href: '/dashboard/collections', label: 'Collections', icon: FolderOpen },
  { href: '/dashboard/page', label: 'My Page', icon: ContactRound },
  ...(FEATURES.books ? [{ href: '/dashboard/books', label: 'Library', icon: BookOpen }] : []),
  ...(FEATURES.recordings
    ? [{ href: '/dashboard/replays', label: 'Recordings', icon: PlayCircle }]
    : []),
];

/**
 * Mentroo's sidebar, the same signed in or not. In the app it sits beside the page (a sheet on
 * phones); on a board it opens as a sheet over the canvas, with the board's own items in
 * `children`. Signed-out visitors and returning guests see their device boards.
 * A shared board can limit its guest menu to that board's actions.
 */
export function SidebarContent({
  me,
  onNewBoard,
  onSearch,
  onNavigate,
  header,
  searchShortcut = true,
  showAppNavigation = true,
  currentHref,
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
  showAppNavigation?: boolean;
  currentHref?: string;
  children?: React.ReactNode;
}) {
  const pathname = usePathname();
  const [shortcut, setShortcut] = useState('Ctrl K');
  useEffect(() => {
    if (/Mac|iPhone|iPad/.test(navigator.platform)) setShortcut('⌘K');
  }, []);
  const online = useOnline();
  const accountId = me && !me.isGuest && online ? me.id : undefined;
  const inBoards = boardViews.some((view) => view.href === pathname);
  return (
    <div className="flex h-full min-h-0 flex-col gap-1.5 px-4 py-4">
      {header ?? (
        <Link
          href={showAppNavigation ? '/dashboard' : '/'}
          onClick={onNavigate}
          className="mb-3 flex items-center gap-2 rounded-md px-1 py-1"
        >
          <LogoMark className="size-8" />
          <Wordmark className="text-xl" />
        </Link>
      )}

      {showAppNavigation && onNewBoard && (
        <Button
          onClick={onNewBoard}
          className="mb-1 h-11 cursor-pointer justify-start rounded-xl px-3 shadow-[inset_0_2px_1px_#ffffff25,0_3px_0_#0002] [&_svg]:size-5"
        >
          <Plus /> New board
        </Button>
      )}
      {showAppNavigation && onSearch && (
        <button
          type="button"
          onClick={onSearch}
          className="mb-3 flex h-10 cursor-pointer items-center gap-2 rounded-xl border bg-background px-3 text-muted-foreground text-sm transition-colors hover:bg-accent hover:text-foreground"
        >
          <Search className="size-4" /> Search boards
          {searchShortcut && (
            <kbd className="ml-auto hidden rounded border bg-muted px-1.5 font-sans text-[11px] md:inline">
              {shortcut}
            </kbd>
          )}
        </button>
      )}

      <nav className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto" aria-label="Mentroo">
        {children}
        {showAppNavigation &&
          NAV.map(({ href, label, icon: Icon }) => (
            <NavLink
              key={href}
              href={href}
              active={
                href === '/dashboard'
                  ? inBoards
                  : href === '/dashboard/collections'
                    ? pathname.startsWith('/dashboard/collection')
                    : pathname === href
              }
              onClick={onNavigate}
              icon={<Icon />}
            >
              {label}
            </NavLink>
          ))}
        {showAppNavigation && (
          <Recents
            current={currentHref ?? (inBoards ? '/dashboard' : pathname)}
            onNavigate={onNavigate}
            account={accountId}
          />
        )}
      </nav>

      <AccountMenu me={me} />
    </div>
  );
}

const itemClass = (active?: boolean) =>
  cn(
    'flex h-11 w-full shrink-0 cursor-pointer items-center gap-3 rounded-xl px-3 md:h-10 text-left text-sm transition-colors [&_svg]:size-4 [&_svg]:shrink-0',
    active
      ? 'bg-secondary font-semibold text-secondary-foreground'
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
type Recent = Omit<RecentItem, 'at'> & { at: number; device?: boolean };

const DEVICE_HIDDEN = 'mentroo-local:recent-hidden';
type Hidden = Record<string, number>;

function readHidden(key: string): Hidden {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? '{}');
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

function Recents({
  current,
  onNavigate,
  account,
}: {
  current: string;
  onNavigate?: () => void;
  account?: string;
}) {
  const [cloud, setCloud] = useState<Recent[] | null>(account ? null : []);
  const [device, setDevice] = useState<Recent[]>([]);
  const [version, setVersion] = useState(0);
  // Like the view preference, dismissal is local to this browser. Use the
  // last-opened stamp so that opening an item again restores its shortcut.
  const cloudKey = `mentroo:recent-hidden:${account}`;
  const [hidden, setHidden] = useState<Hidden>({});
  useEffect(() => {
    const refresh = () => setHidden({ ...readHidden(DEVICE_HIDDEN), ...readHidden(cloudKey) });
    refresh();
    const storage = (event: StorageEvent) => {
      if (event.key === DEVICE_HIDDEN || event.key === cloudKey) refresh();
    };
    window.addEventListener('storage', storage);
    return () => window.removeEventListener('storage', storage);
  }, [cloudKey]);

  function hide(item: Recent) {
    const key = item.device ? DEVICE_HIDDEN : cloudKey;
    const next = readHidden(key);
    next[item.href] = item.at;
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      toast.error('Could not save this preference in your browser.');
      return;
    }
    setHidden((old) => ({ ...old, [item.href]: item.at }));
    toast.success('Removed from Recent', {
      description: 'It will return when you open it again.',
      action: {
        label: 'Undo',
        onClick: () => {
          const entries = readHidden(key);
          if (entries[item.href] !== item.at) return;
          delete entries[item.href];
          try {
            localStorage.setItem(key, JSON.stringify(entries));
            setHidden((old) => {
              const updated = { ...old };
              delete updated[item.href];
              return updated;
            });
          } catch {
            toast.error('Could not restore the shortcut.');
          }
        },
      },
    });
  }

  const [open, setOpen] = useState(true);
  useEffect(() => {
    try {
      if (localStorage.getItem(RECENT_OPEN) === 'false') setOpen(false);
    } catch {}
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
      (all) =>
        !cancelled &&
        setCloud(
          all
            .filter(
              (r) =>
                r.kind === 'board' ||
                (FEATURES.books && (FEATURES.readingRooms || r.href.startsWith('/read/'))),
            )
            .map((r) => ({ ...r, at: Date.parse(r.at) })),
        ),
      () => !cancelled && setCloud([]),
    );
    return () => {
      cancelled = true;
    };
  }, [version, current, account]);

  // What's on this device, by when it was last used.
  useEffect(() => {
    const load = () =>
      void Promise.all([listBoardMetadata(), FEATURES.books ? listBooks() : []]).then(
        ([boards, books]) =>
          setDevice([
            ...boards.map(
              (b): Recent => ({
                kind: 'board',
                id: b.id,
                title: b.title,
                href: `/local/board?id=${b.id}`,
                at: b.openedAt ?? b.updatedAt,
                device: true,
                collectionId: b.collectionId,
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
                device: true,
                ownerName: null,
              }),
            ),
          ]),
        () => setDevice([]),
      );
    load();
    return onLocalChange(load);
  }, []);

  const items = useMemo(
    () =>
      [...(account && cloud ? cloud : []), ...device]
        .filter((item) => hidden[item.href] !== item.at)
        .sort((a, b) => b.at - a.at)
        .slice(0, LIMITS.recents),
    [account, cloud, device, hidden],
  );
  const [now, setNow] = useState(Date.now);
  const visible = open && items.length > 0;
  useEffect(() => {
    if (!visible) return;
    const refresh = () => setNow(Date.now());
    refresh();
    const timer = window.setInterval(refresh, 60_000);
    return () => window.clearInterval(timer);
  }, [visible]);

  if ((account && cloud === null) || !items.length) return null;
  return (
    <>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="mt-3 flex h-11 shrink-0 cursor-pointer items-center gap-2.5 px-3 font-semibold text-[11px] text-muted-foreground uppercase tracking-[0.1em] hover:text-foreground"
      >
        Recent
        <span aria-hidden className="h-px flex-1 bg-border" />
        <ChevronRight
          aria-hidden
          className={cn('size-3.5 motion-safe:transition-transform', open && 'rotate-90')}
        />
      </button>
      {open &&
        items.map((r) => {
          const shared = r.ownerName !== null;
          const active = current === r.href;
          const Storage = r.device ? HardDrive : Cloud;
          const location = r.device
            ? 'On this device'
            : shared
              ? `Shared by ${r.ownerName} · Cloud`
              : 'In your account · Cloud';
          const opened = new Date(r.at);
          const description = `${location} · Last opened ${opened.toLocaleString()}`;
          return (
            <div
              key={r.href}
              className={cn(
                'recent-row relative flex h-11 shrink-0 items-center rounded-xl pr-1 transition-colors hover:bg-accent focus-within:bg-accent has-[button[aria-expanded=true]]:bg-accent md:h-9 pointer-coarse:h-11',
                active &&
                  'bg-secondary text-secondary-foreground before:absolute before:left-0 before:h-4 before:w-0.5 before:rounded-full before:bg-brand',
              )}
            >
              <Link
                prefetch={false}
                href={r.href}
                onClick={onNavigate}
                aria-current={active ? 'page' : undefined}
                aria-label={r.title}
                aria-description={description}
                title={`${r.title} · ${description}`}
                className="flex h-full min-w-0 flex-1 items-center gap-3 rounded-xl pl-3 focus-visible:outline-ring"
              >
                <Storage
                  data-storage={r.device ? 'device' : 'cloud'}
                  aria-hidden
                  className={cn(
                    'size-4 shrink-0',
                    r.device ? 'fill-device/10 text-device' : 'fill-cloud/15 text-cloud',
                  )}
                />
                <span className="flex min-w-0 flex-1 items-center gap-1.5">
                  <span
                    className={cn('truncate text-sm', active ? 'font-semibold' : 'font-medium')}
                  >
                    {r.title}
                  </span>
                  {r.kind === 'book' && (
                    <FileText aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                  )}
                  {shared && (
                    <Users aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                  )}
                </span>
                <time
                  className="shrink-0 whitespace-nowrap text-right text-muted-foreground text-xs tabular-nums"
                  dateTime={opened.toISOString()}
                >
                  {recentTime(opened, now)}
                </time>
              </Link>
              <BoardActionsMenu
                board={r}
                mode={
                  r.kind === 'book' ? 'book' : r.device ? 'device' : shared ? 'shared' : 'owned'
                }
                accountId={account}
                recent={{ href: r.href, active, remove: () => hide(r) }}
              />
            </div>
          );
        })}
    </>
  );
}

function recentTime(opened: Date, now: number) {
  const minutes = Math.floor((now - opened.getTime()) / 60_000);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h`;
  if (minutes < 7 * 1440) return `${Math.floor(minutes / 1440)}d`;
  return opened.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: opened.getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric',
  });
}

/**
 * You, at the foot of the sidebar: theme, backing up this device and installing the app, and
 * signing in or out.
 */
function AccountMenu({ me }: { me: Me | null }) {
  const router = useRouter();
  const [settings, setSettings] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const signOut = async () => {
    const { error } = await supabase().auth.signOut();
    if (error) {
      toast.error('Couldn’t sign out. Check your connection and try again.');
      return;
    }
    forgetMe();
    await clearLocalBoards();
    location.replace('/');
  };
  const install = useInstall();
  const account = me && !me.isGuest ? me : null;
  const name = account ? account.displayName : me ? 'Guest' : 'Not signed in';
  const signIn = () =>
    router.push(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="mt-2 flex cursor-pointer items-center gap-2 rounded-xl border bg-background px-2.5 py-2.5 text-left text-sm transition-colors hover:bg-accent"
          >
            <Avatar className="size-7">
              <AvatarFallback className="bg-secondary text-secondary-foreground text-xs">
                {account ? (
                  truncateText(account.displayName, 1).toUpperCase()
                ) : (
                  <UserRound className="size-4" />
                )}
              </AvatarFallback>
            </Avatar>
            <span className="min-w-0 flex-1 truncate">{name}</span>
            <ChevronsUpDown className="size-4 text-muted-foreground" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side="top"
          align="start"
          className="w-60 rounded-xl p-1.5 [&_[role=menuitem]]:min-h-10 [&_[role=menuitem]]:gap-2.5 [&_[role=menuitem]]:px-2.5 pointer-coarse:[&_[role=menuitem]]:min-h-11"
        >
          {account ? (
            <DropdownMenuLabel className="font-normal">
              <div className="truncate font-medium">{account.displayName}</div>
              {account.email && (
                <div className="truncate text-muted-foreground text-xs">{account.email}</div>
              )}
            </DropdownMenuLabel>
          ) : (
            <>
              <DropdownMenuLabel className="font-normal text-muted-foreground text-xs">
                {FEATURES.books ? 'Your boards and PDFs' : 'Your boards'} are on this device. Sign
                in to share and sync them.
              </DropdownMenuLabel>
              <DropdownMenuItem onSelect={signIn}>
                <LogIn /> Sign in
              </DropdownMenuItem>
            </>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setSettings(true)}>
            <Settings /> {account ? 'Account settings' : 'Settings'}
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
                onSelect={() => {
                  if (pendingBoard(account.id)) setConfirmSignOut(true);
                  else void signOut();
                }}
              >
                <LogOut /> Sign out
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDialog
        open={confirmSignOut}
        onOpenChange={setConfirmSignOut}
        title="Sign out with pending uploads?"
        message="Signing out clears unsynced drawings and images from this device. Cancel and reopen the board to finish syncing first."
        action="Sign out and discard"
        onConfirm={() => void signOut()}
      />
      <AccountSettings account={account} open={settings} onOpenChange={setSettings} />
    </>
  );
}
