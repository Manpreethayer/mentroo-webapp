'use client';

import type { BoardScope, BoardSummary } from '@mentroo/shared';
import { LIMITS } from '@mentroo/shared/constants';
import {
  Check,
  Copy,
  LayoutGrid,
  List,
  LogOut,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  Users,
  WifiOff,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { PlaceIcon } from '@/components/books/book-cover';
import { LoadMore } from '@/components/load-more';
import { useBlobUrls } from '@/components/local/blob-urls';
import { DeviceNotice } from '@/components/local/device-notice';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { api } from '@/lib/api';
import { type LocalBoard, listBoards, onLocalChange } from '@/lib/local/store';
import { usePages } from '@/lib/use-pages';
import { cn } from '@/lib/utils';
import { useAccount, useNewBoard } from './app-shell';
import { DeviceBoardRow, DeviceBoardTile } from './device-boards';
import { boardsChanged, useBoardsChanged } from './sidebar';
import { SignInPrompt } from './sign-in-prompt';

const COPY: Record<
  BoardScope,
  { title: string; blurb: string; empty: string; emptyBlurb: string }
> = {
  owned: {
    title: 'Your boards',
    blurb: 'One board for each person, group or project. Come back to it any time.',
    empty: 'Create your first board',
    emptyBlurb:
      'Name it after a person, group or project, then send the link. Invite one person or a whole group. Nobody needs an account.',
  },
  shared: {
    title: 'Shared with me',
    blurb: 'Boards other people invited you to.',
    empty: 'Nothing shared with you yet',
    emptyBlurb: 'When someone sends you a Mentroo link and you open it, the board shows up here.',
  },
  deleted: {
    title: 'Deleted',
    blurb: `Nobody can open these. Restore one to bring it back for everyone; after ${LIMITS.deletedBoardDays} days it’s erased for good.`,
    empty: 'Nothing deleted',
    emptyBlurb: 'Boards you delete come here, so you can bring them back.',
  },
};

const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
/** "today", "yesterday", "3 days ago", then a date. */
export function when(iso: string | null) {
  if (!iso) return null;
  const d = new Date(iso);
  const days = Math.round((startOfDay(d) - startOfDay(new Date())) / 86_400_000);
  if (days > -7) return rtf.format(days, 'day');
  return d.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
  });
}
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

type View = 'list' | 'grid';
const VIEW_KEY = 'mentroo:boards-view';

const SIGN_IN: Record<Exclude<BoardScope, 'owned'>, { icon: React.ReactNode; message: string }> = {
  shared: {
    icon: <Users />,
    message: 'Boards people invite you to show up here. Sign in to open invites and draw together.',
  },
  deleted: {
    icon: <Trash2 />,
    message:
      'Boards deleted from your account wait here, so you can bring them back. Boards on this device are erased right away.',
  },
};

/**
 * One of the dashboard's board lists, as cards (default) or rows, a page at a time. Your boards
 * are the account's and this device's together (signed out, just this device's).
 */
export function BoardList({ scope }: { scope: BoardScope }) {
  const newBoard = useNewBoard();
  const me = useAccount();
  const [view, setView] = useState<View>('grid');
  useEffect(() => {
    if (localStorage.getItem(VIEW_KEY) === 'list') setView('list');
  }, []);
  const changeView = (v: View) => {
    setView(v);
    localStorage.setItem(VIEW_KEY, v);
  };

  const fetchPage = useCallback((cursor?: string) => api.boards({ scope, cursor }), [scope]);
  const list = usePages<BoardSummary>(me ? fetchPage : null);
  const { reload, setItems } = list;
  useBoardsChanged(useCallback(() => void reload(), [reload]));

  // Offline, the account's boards can't load: show this device's, and say so.
  const offline = Boolean(list.error) && typeof navigator !== 'undefined' && !navigator.onLine;
  useEffect(() => {
    if (list.error && navigator.onLine) toast.error(list.error);
  }, [list.error]);

  const [device, setDevice] = useState<LocalBoard[]>([]);
  useEffect(() => {
    if (scope !== 'owned') return;
    const load = () => void listBoards().then(setDevice, () => setDevice([]));
    load();
    return onLocalChange(load);
  }, [scope]);
  const previews = useBlobUrls(device, 'preview');

  const drop = (id: string) => setItems((all) => all?.filter((b) => b.id !== id) ?? null);
  const replace = (next: BoardSummary) =>
    setItems((all) => all?.map((b) => (b.id === next.id ? next : b)) ?? null);

  const copy = COPY[scope];
  const cloud = !me || list.error ? [] : list.items;
  const boards: Entry[] | null =
    cloud === null
      ? null
      : [
          ...cloud.map(
            (b): Entry => ({
              place: 'cloud',
              at: Date.parse(b.lastSessionAt ?? b.savedAt),
              board: b,
            }),
          ),
          ...device.map((b): Entry => ({ place: 'device', at: b.updatedAt, board: b })),
        ].sort((a, b) => b.at - a.at);

  if (scope !== 'owned' && !me) return <SignInPrompt title={copy.title} {...SIGN_IN[scope]} />;

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-8 sm:py-10">
      {scope === 'owned' && me && <DeviceNotice />}
      {offline && (
        <p className="mb-6 flex items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-muted-foreground text-sm">
          <WifiOff className="size-4 shrink-0" aria-hidden /> You’re offline. Showing the boards on
          this device.
        </p>
      )}
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-heading font-medium text-3xl tracking-tight">{copy.title}</h1>
          <p className="mt-1 text-muted-foreground">{copy.blurb}</p>
        </div>
        <div className="flex items-center gap-2">
          <fieldset className="flex rounded-lg border bg-card p-0.5 shadow-xs">
            <legend className="sr-only">View</legend>
            {(
              [
                ['grid', LayoutGrid, 'Cards'],
                ['list', List, 'List'],
              ] as const
            ).map(([v, Icon, label]) => (
              <button
                key={v}
                type="button"
                aria-label={label}
                aria-pressed={view === v}
                onClick={() => changeView(v)}
                className={cn(
                  'inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors [&_svg]:size-4',
                  view === v ? 'bg-secondary text-secondary-foreground' : 'hover:text-foreground',
                )}
              >
                <Icon />
              </button>
            ))}
          </fieldset>
          {scope === 'owned' && (
            <Button onClick={newBoard}>
              <Plus /> New board
            </Button>
          )}
        </div>
      </div>

      {boards === null ? (
        view === 'grid' ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(14.5rem,1fr))] gap-x-5 gap-y-7">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="aspect-[16/10] rounded-xl" />
            ))}
          </div>
        ) : (
          <div className="grid gap-2">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-14 rounded-lg" />
            ))}
          </div>
        )
      ) : boards.length === 0 ? (
        <div className="flex flex-col items-center rounded-xl border border-dashed px-6 py-14 text-center">
          <h2 className="font-medium">{copy.empty}</h2>
          <p className="mt-1 max-w-md text-muted-foreground text-sm">
            {scope === 'owned' && !me
              ? 'Draw, plan or teach. It’s kept on this device, private and offline. Sign in when you want to share it.'
              : copy.emptyBlurb}
          </p>
          {scope === 'owned' && (
            <Button className="mt-5" onClick={newBoard}>
              <Plus /> New board
            </Button>
          )}
        </div>
      ) : view === 'list' ? (
        <div className="overflow-hidden rounded-xl border bg-card">
          <div className="hidden grid-cols-[minmax(0,1fr)_4.5rem_5rem_7rem_8.5rem] gap-4 border-b px-4 py-2 text-muted-foreground text-xs md:grid">
            <span>Name</span>
            <span>People</span>
            <span>Recordings</span>
            <span>{scope === 'deleted' ? 'Deleted' : 'Last recorded'}</span>
            <span />
          </div>
          <ul>
            {boards.map((e) =>
              e.place === 'device' ? (
                <DeviceBoardRow key={e.board.id} board={e.board} />
              ) : (
                <BoardRow
                  key={e.board.id}
                  board={e.board}
                  scope={scope}
                  onGone={() => drop(e.board.id)}
                  onChanged={replace}
                />
              ),
            )}
          </ul>
        </div>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(14.5rem,1fr))] gap-x-5 gap-y-7">
          {boards.map((e) =>
            e.place === 'device' ? (
              <DeviceBoardTile
                key={e.board.id}
                board={e.board}
                previewUrl={previews.get(e.board.id)}
              />
            ) : (
              <BoardTile
                key={e.board.id}
                board={e.board}
                scope={scope}
                onGone={() => drop(e.board.id)}
                onChanged={replace}
              />
            ),
          )}
        </ul>
      )}
      <LoadMore
        hasMore={list.hasMore}
        loading={list.loadingMore}
        onLoad={() => void list.loadMore()}
        label="Show more boards"
      />
    </div>
  );
}

type Entry =
  | { place: 'cloud'; at: number; board: BoardSummary }
  | { place: 'device'; at: number; board: LocalBoard };

interface ItemProps {
  board: BoardSummary;
  scope: BoardScope;
  /** It left this list (deleted, or restored). */
  onGone: () => void;
  onChanged: (board: BoardSummary) => void;
}

function Initial({ title }: { title: string }) {
  return (
    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-secondary font-medium text-secondary-foreground text-sm">
      {title.slice(0, 1).toUpperCase()}
    </span>
  );
}

const recordingsText = (n: number) =>
  n === 0 ? 'No recordings' : n === 1 ? '1 recording' : `${n} recordings`;

function BoardRow(props: ItemProps) {
  const { board, scope } = props;
  const actions = useBoardActions(props);
  const date = scope === 'deleted' ? when(board.deletedAt) : when(board.lastSessionAt);
  const open = scope !== 'deleted';
  return (
    <li className="group relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 border-b px-4 py-3 last:border-b-0 hover:bg-accent/40 md:grid-cols-[minmax(0,1fr)_4.5rem_5rem_7rem_8.5rem]">
      <div className="flex min-w-0 items-center gap-3">
        <Initial title={board.title} />
        <div className="min-w-0">
          {open ? (
            <Link
              href={`/b/${board.id}`}
              className="block truncate font-medium after:absolute after:inset-0"
            >
              {board.title}
            </Link>
          ) : (
            <span className="block truncate font-medium">{board.title}</span>
          )}
          <span className="block truncate text-muted-foreground text-xs md:hidden">
            {[board.ownerName, recordingsText(board.sessionCount), date]
              .filter(Boolean)
              .join(' · ')}
          </span>
          {board.ownerName && (
            <span className="hidden truncate text-muted-foreground text-xs md:block">
              {board.ownerName}’s board
            </span>
          )}
        </div>
      </div>
      <span className="hidden items-center gap-1.5 text-muted-foreground text-sm md:flex">
        <Users className="size-3.5" /> {board.memberCount}
      </span>
      <span className="hidden text-muted-foreground text-sm md:block">{board.sessionCount}</span>
      <span className="hidden text-muted-foreground text-sm md:block">{date ?? '—'}</span>
      <div className="relative z-10 flex items-center justify-end gap-1">{actions.controls}</div>
      {actions.dialogs}
    </li>
  );
}

/** A board as a card: a picture of its drawing, then its name and how it's been used. */
function BoardTile(props: ItemProps) {
  const { board, scope } = props;
  const actions = useBoardActions(props);
  const date = scope === 'deleted' ? when(board.deletedAt) : when(board.lastSessionAt);
  const open = scope !== 'deleted';
  const meta = [
    board.ownerName ? `${board.ownerName}’s board` : null,
    scope === 'deleted' ? (date ? `Deleted ${date}` : null) : recordingsText(board.sessionCount),
  ]
    .filter(Boolean)
    .join(' · ');
  const picture = (
    <span
      className={cn(
        'relative block aspect-[16/10] overflow-hidden rounded-xl border shadow-xs transition-[box-shadow,transform]',
        open && 'group-hover:-translate-y-0.5 group-hover:shadow-md',
        board.previewUrl ? 'bg-[#fcfbf8]' : 'canvas-dots bg-muted/50',
      )}
    >
      {board.previewUrl ? (
        // biome-ignore lint/performance/noImgElement: a signed storage URL, not a page asset
        <img src={board.previewUrl} alt="" className="size-full object-contain p-2" />
      ) : (
        <span className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-muted-foreground">
          <Initial title={board.title} />
          <span className="text-xs">Nothing drawn yet</span>
        </span>
      )}
    </span>
  );
  return (
    <li className="group relative">
      {open ? (
        <Link
          href={`/b/${board.id}`}
          className="block rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {picture}
        </Link>
      ) : (
        picture
      )}
      <div className="mt-2.5 flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            {open ? (
              <Link
                href={`/b/${board.id}`}
                className="min-w-0 flex-1 truncate font-medium text-sm"
                title={board.title}
              >
                {board.title}
              </Link>
            ) : (
              <span className="min-w-0 flex-1 truncate font-medium text-sm">{board.title}</span>
            )}
            {scope === 'owned' && <PlaceIcon place="cloud" />}
          </div>
          <span className="flex items-center gap-2 truncate text-muted-foreground text-xs">
            <span className="flex shrink-0 items-center gap-1">
              <Users className="size-3" /> {board.memberCount}
            </span>
            <span className="truncate">{meta}</span>
          </span>
        </div>
        <div className="-mt-0.5 flex shrink-0 items-center gap-1">{actions.controls}</div>
      </div>
      {actions.dialogs}
    </li>
  );
}

/** What you can do with a board in a list: per scope, plus the rename and delete dialogs. */
function useBoardActions({ board, scope, onGone, onChanged }: ItemProps) {
  const router = useRouter();
  const me = useAccount();
  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState(board.title);
  const [busy, setBusy] = useState(false);

  async function copyLink() {
    try {
      const full = await api.board(board.id);
      if (!full.inviteUrl) return;
      try {
        await navigator.clipboard.writeText(full.inviteUrl);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
        toast.success('Invite link copied');
      } catch {
        toast.message(`Share this link for “${board.title}”`, {
          description: full.inviteUrl,
          duration: 20_000,
        });
      }
    } catch {
      toast.error('Could not get the link.');
    }
  }

  async function rename(e: React.FormEvent) {
    e.preventDefault();
    const next = title.trim();
    if (!next || next === board.title) return setRenaming(false);
    setBusy(true);
    try {
      await api.renameBoard(board.id, next);
      onChanged({ ...board, title: next });
      boardsChanged();
      setRenaming(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not rename the board.');
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    try {
      await api.archiveBoard(board.id);
      onGone();
      boardsChanged();
      toast.success(`Deleted “${board.title}”`, {
        duration: 10_000,
        action: {
          label: 'Undo',
          onClick: () =>
            void api
              .restoreBoard(board.id)
              .then(boardsChanged, () => toast.error('Could not bring the board back.')),
        },
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete the board.');
    }
  }

  /** Leave a shared board, or erase a deleted one. */
  async function letGo(request: () => Promise<unknown>, done: string) {
    try {
      await request();
      onGone();
      boardsChanged();
      toast.success(done);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'That didn’t work. Try again.');
    }
  }

  async function restore() {
    setBusy(true);
    try {
      await api.restoreBoard(board.id);
      onGone();
      boardsChanged();
      toast.success(`Restored “${board.title}”`, {
        action: { label: 'Open', onClick: () => router.push(`/b/${board.id}`) },
      });
    } catch {
      toast.error('Could not restore the board.');
    } finally {
      setBusy(false);
    }
  }

  if (scope === 'shared')
    return {
      controls: (
        <Button variant="ghost" size="sm" onClick={() => setConfirming(true)}>
          <LogOut /> Leave
        </Button>
      ),
      dialogs: (
        <ConfirmDialog
          open={confirming}
          onOpenChange={setConfirming}
          title={`Leave “${board.title}”?`}
          message="You won’t see it or its recordings any more. To come back, ask for a new invite link."
          action="Leave"
          onConfirm={() =>
            me && letGo(() => api.removeMember(board.id, me.id), `You left “${board.title}”`)
          }
        />
      ),
    };
  if (scope === 'deleted')
    return {
      controls: (
        <>
          <Button variant="outline" size="sm" onClick={restore} disabled={busy}>
            {busy ? <Spinner /> : <RotateCcw />} Restore
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Erase ${board.title} for good`}
            title="Erase"
            onClick={() => setConfirming(true)}
          >
            <Trash2 />
          </Button>
        </>
      ),
      dialogs: (
        <ConfirmDialog
          open={confirming}
          onOpenChange={setConfirming}
          title={`Erase “${board.title}” for good?`}
          message="The board and its recordings are erased now. This can’t be undone."
          action="Erase"
          onConfirm={() => letGo(() => api.eraseBoard(board.id), `Erased “${board.title}”`)}
        />
      ),
    };

  return {
    controls: (
      <>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Copy invite link for ${board.title}`}
          onClick={copyLink}
          className="opacity-100 md:opacity-0 md:focus-visible:opacity-100 md:group-hover:opacity-100"
        >
          {copied ? <Check className="text-brand" /> : <Copy />}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={`More for ${board.title}`}>
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={copyLink}>
              <Copy /> Copy link
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => {
                setTitle(board.title);
                setRenaming(true);
              }}
            >
              <Pencil /> Rename
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => setConfirming(true)}>
              <Trash2 /> Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </>
    ),
    dialogs: (
      <>
        <Dialog open={renaming} onOpenChange={setRenaming}>
          <DialogContent className="sm:max-w-sm">
            <form onSubmit={rename} className="grid gap-4">
              <DialogHeader>
                <DialogTitle>Rename board</DialogTitle>
              </DialogHeader>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={80}
                aria-label="Board name"
                autoFocus
              />
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setRenaming(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={busy || !title.trim()}>
                  {busy && <Spinner />} Save
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
        <ConfirmDialog
          open={confirming}
          onOpenChange={setConfirming}
          title={`Delete “${board.title}”?`}
          message="It leaves your boards, and anyone you invited loses access to it and its recordings. You can restore it from Deleted."
          action="Delete"
          onConfirm={remove}
        />
      </>
    ),
  };
}

function ConfirmDialog({
  open,
  onOpenChange,
  title,
  message,
  action,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  message: string;
  action: string;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{message}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onConfirm}>
            {action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
