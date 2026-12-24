'use client';

import type { BoardScope, BoardSummary } from '@mentroo/shared';
import { FEATURES, LIMITS } from '@mentroo/shared/constants';
import {
  AlertCircle,
  CopyPlus,
  LayoutGrid,
  List,
  LogOut,
  MoreHorizontal,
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
import { LoadMore } from '@/components/load-more';
import { useBlobUrls } from '@/components/local/blob-urls';
import { DeviceNotice } from '@/components/local/device-notice';
import { ConfirmDialog } from '@/components/local/dialogs';
import { PlaceIcon } from '@/components/storage-badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { useOnline } from '@/hooks/use-online';
import { api } from '@/lib/api';
import { type LocalBoard, listBoards, listCollections, onLocalChange } from '@/lib/local/store';
import { pendingBoard } from '@/lib/local-boards';
import { usePages } from '@/lib/use-pages';
import { cn } from '@/lib/utils';
import { useAccount, useNewBoard } from './app-shell';
import { BoardActionsMenu } from './board-actions-menu';
import { BoardCover, BoardInitial, BoardStack } from './board-cover';
import { boardsChanged, useBoardsChanged } from './board-events';
import { BoardViews } from './board-views';
import { CopyDialog } from './copy-dialog';
import { DeviceBoardRow, DeviceBoardTile } from './device-boards';
import { SignInPrompt } from './sign-in-prompt';

const COPY: Record<
  BoardScope,
  { title: string; blurb: string; empty: string; emptyBlurb: string }
> = {
  owned: {
    title: 'My boards',
    blurb: 'Saved in this browser. Sign in to share a board.',
    empty: 'Create your first board',
    emptyBlurb: 'Start with a blank canvas. Invite others with a link when you’re ready.',
  },
  shared: {
    title: 'Shared with me',
    blurb: 'Boards shared directly with you. Find shared collections under Collections.',
    empty: 'Nothing shared with you yet',
    emptyBlurb: 'When someone sends you a Mentroo link and you open it, the board shows up here.',
  },
  deleted: {
    title: 'Deleted',
    blurb: `You can restore account boards for ${LIMITS.deletedBoardDays} days after deletion.`,
    empty: 'No deleted boards',
    emptyBlurb: `Account boards stay here for ${LIMITS.deletedBoardDays} days. Boards deleted from this device can’t be restored.`,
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
    message:
      'Sign in to see all the boards shared with your account. You can also join a board directly from its invite link.',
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
  const [view, setView] = useState<View>(() => {
    try {
      return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'grid';
    } catch {
      return 'grid';
    }
  });
  const changeView = (v: View) => {
    setView(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {}
  };

  const fetchPage = useCallback((cursor?: string) => api.boards({ scope, cursor }), [scope]);
  const online = useOnline();
  const offline = !!me && !online;
  const list = usePages<BoardSummary>(me && online ? fetchPage : null);
  const { reload, setItems } = list;
  useBoardsChanged(useCallback(() => void reload(), [reload]));

  const [pending, setPending] = useState<string>();
  useEffect(() => {
    const refresh = () => setPending(me ? pendingBoard(me.id) : undefined);
    refresh();
    window.addEventListener('storage', refresh);
    window.addEventListener('pageshow', refresh);
    return () => {
      window.removeEventListener('storage', refresh);
      window.removeEventListener('pageshow', refresh);
    };
  }, [me]);

  const [device, setDevice] = useState<(LocalBoard & { collectionTitle?: string })[] | null>(
    scope === 'owned' ? null : [],
  );
  useEffect(() => {
    if (scope !== 'owned') return;
    const load = () =>
      void Promise.all([listBoards(), listCollections()]).then(
        ([items, folders]) => {
          const names = new Map(folders.map((c) => [c.id, c.title]));
          setDevice(
            items.map((b) => ({
              ...b,
              collectionTitle: b.collectionId ? names.get(b.collectionId) : undefined,
            })),
          );
        },
        () => setDevice([]),
      );
    load();
    return onLocalChange(load);
  }, [scope]);
  const previews = useBlobUrls(device, 'preview');

  const drop = (id: string) => setItems((all) => all?.filter((b) => b.id !== id) ?? null);
  const replace = (next: BoardSummary) =>
    setItems((all) => all?.map((b) => (b.id === next.id ? next : b)) ?? null);

  const copy = COPY[scope];
  const cloud = !me || offline ? [] : (list.items ?? (list.error ? [] : null));
  const boards: Entry[] | null =
    cloud === null || device === null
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
        ];
  // Only My boards merges two sources. The server already orders shared and deleted boards.
  if (scope === 'owned') boards?.sort((a, b) => b.at - a.at);

  const grid = cn(
    'grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3 xl:grid-cols-4',
    scope === 'owned' && 'min-[360px]:grid-cols-2',
  );
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-8 sm:py-9 lg:px-12">
      <div className="mb-3 flex min-h-11 items-center justify-between gap-2 sm:mb-4">
        <h1 className="font-heading font-medium text-3xl tracking-tight sm:text-4xl">Boards</h1>
        <div className="flex items-center gap-2">
          {!!boards?.length && (
            <fieldset className="flex rounded-xl border bg-card p-1 shadow-xs">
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
                  title={label}
                  aria-pressed={view === v}
                  onClick={() => changeView(v)}
                  className={cn(
                    'inline-flex size-9 pointer-coarse:size-10 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors [&_svg]:size-4',
                    view === v
                      ? 'bg-secondary text-secondary-foreground shadow-xs'
                      : 'hover:text-foreground',
                  )}
                >
                  <Icon />
                </button>
              ))}
            </fieldset>
          )}
          {(scope !== 'owned' || !!boards?.length) && (
            <Button
              className="h-11 rounded-xl px-3 md:hidden"
              aria-label="New board"
              onClick={newBoard}
            >
              <Plus />
              <span className="max-[470px]:sr-only">New board</span>
            </Button>
          )}
        </div>
      </div>
      <BoardViews scope={scope} />
      {scope === 'owned' && me && !offline && <DeviceNotice />}
      {scope === 'owned' && pending && online && (
        <p className="mb-4 rounded-xl border bg-muted/40 px-4 py-3 text-sm">
          Some board changes are saved only on this device.{' '}
          <Link
            href={`/b/${encodeURIComponent(pending)}`}
            className="font-medium text-brand underline underline-offset-4"
          >
            Reopen board to sync
          </Link>
        </p>
      )}
      {(offline || list.error) && (
        <div
          role="status"
          className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-3 text-sm"
        >
          {offline ? <WifiOff className="size-4" /> : <AlertCircle className="size-4" />}
          <p className="min-w-40 flex-1">
            {offline
              ? scope === 'owned'
                ? 'You’re offline. You can still open boards on this device.'
                : `Reconnect to see your ${scope === 'shared' ? 'shared' : 'deleted'} boards.`
              : 'Couldn’t load all your boards. Check your connection and try again.'}
          </p>
          {!offline && (
            <Button variant="outline" className="h-10" onClick={() => void reload()}>
              Try again
            </Button>
          )}
        </div>
      )}
      {!!boards?.length && !offline && !list.error && (scope !== 'owned' || !me) && (
        <p className="mb-5 text-muted-foreground text-sm">{copy.blurb}</p>
      )}
      {scope !== 'owned' && !me ? (
        <SignInPrompt embedded title={copy.title} {...SIGN_IN[scope]} />
      ) : (offline || list.error) && boards?.length === 0 ? (
        scope === 'owned' ? (
          <Button className="h-11" onClick={newBoard}>
            <Plus />
            New board
          </Button>
        ) : (
          <Button variant="outline" className="h-11" asChild>
            <Link href="/dashboard">My boards</Link>
          </Button>
        )
      ) : boards === null ? (
        view === 'grid' ? (
          <div className={grid}>
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="aspect-[16/11] rounded-2xl" />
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
        <div className="flex flex-col items-center rounded-3xl border bg-card bg-[radial-gradient(ellipse_at_top,var(--secondary),transparent_72%)] px-6 py-14 text-center shadow-[0_3px_0_var(--border)] sm:py-20">
          {scope === 'owned' ? (
            <BoardStack />
          ) : (
            <span className="mb-5 grid size-14 place-items-center rounded-2xl border bg-card text-brand shadow-sm">
              {scope === 'shared' ? <Users /> : <Trash2 />}
            </span>
          )}
          <h2 className="font-heading font-medium text-2xl tracking-tight sm:text-3xl">
            {copy.empty}
          </h2>
          <p className="mt-2 max-w-sm text-balance text-muted-foreground text-sm leading-relaxed">
            {scope === 'owned' && !me
              ? 'Your board saves in this browser and works offline. Sign in when you’re ready to share it.'
              : copy.emptyBlurb}
          </p>
          {scope === 'owned' && (
            <Button
              className="mt-6 h-11 cursor-pointer rounded-xl px-5 shadow-md"
              onClick={newBoard}
            >
              <Plus /> New board
            </Button>
          )}
        </div>
      ) : view === 'list' ? (
        <div className="overflow-hidden rounded-xl border bg-card">
          <div
            className={cn(
              'hidden gap-4 border-b px-4 py-2 text-muted-foreground text-xs lg:grid',
              boardColumns,
            )}
          >
            <span>Name</span>
            <span>{scope === 'owned' ? 'People' : ''}</span>
            {FEATURES.recordings && <span>Recordings</span>}
            <span>
              {scope === 'deleted' ? 'Deleted' : FEATURES.recordings ? 'Last recorded' : 'Created'}
            </span>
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
        <ul className={grid}>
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
        hasMore={list.hasMore && !list.error && !offline}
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
  insideSharedCollection?: boolean;
  scope: BoardScope;
  /** It left this list (deleted, or restored). */
  onGone: () => void;
  onChanged: (board: BoardSummary) => void;
}

export const boardColumns = FEATURES.recordings
  ? 'lg:grid-cols-[minmax(0,1fr)_4.5rem_5rem_7rem_8.5rem]'
  : 'lg:grid-cols-[minmax(0,1fr)_4.5rem_7rem_8.5rem]';

const recordingsText = (n: number) =>
  n === 0 ? 'No recordings' : n === 1 ? '1 recording' : `${n} recordings`;

function BoardRow(props: ItemProps) {
  const { board, scope } = props;
  const actions = useBoardActions(props);
  const date =
    scope === 'deleted'
      ? when(board.deletedAt)
      : when(FEATURES.recordings ? board.lastSessionAt : board.savedAt);
  const open = scope !== 'deleted';
  return (
    <li
      className={cn(
        'group relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 border-b px-4 py-3 last:border-b-0 hover:bg-accent/40',
        boardColumns,
      )}
    >
      <div className="flex min-w-0 items-center gap-3">
        <BoardInitial title={board.title} />
        <div className="min-w-0">
          <div className="flex items-center gap-2">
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
            {scope === 'owned' && <PlaceIcon place="cloud" />}
          </div>
          <span className="block truncate text-muted-foreground text-xs lg:hidden">
            {[
              board.collectionTitle,
              board.ownerName,
              FEATURES.recordings && recordingsText(board.sessionCount),
              date,
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
          {board.collectionTitle && (
            <span className="hidden truncate text-muted-foreground text-xs lg:block">
              {board.collectionTitle}
            </span>
          )}
          {board.ownerName && (
            <span className="hidden truncate text-muted-foreground text-xs lg:block">
              {board.ownerName}’s board
            </span>
          )}
        </div>
      </div>
      <span className="hidden items-center gap-1.5 text-muted-foreground text-sm lg:flex">
        {scope === 'owned' && (
          <>
            <Users className="size-3.5" /> {board.memberCount}
          </>
        )}
      </span>
      {FEATURES.recordings && (
        <span className="hidden text-muted-foreground text-sm lg:block">{board.sessionCount}</span>
      )}
      <span className="hidden text-muted-foreground text-sm lg:block">{date ?? '—'}</span>
      <div className="relative z-10 flex items-center justify-end gap-1">{actions.controls}</div>
      {actions.dialogs}
    </li>
  );
}

/** A board as a card: a picture of its drawing, then its name and how it's been used. */
export function BoardTile(props: ItemProps) {
  const { board, scope } = props;
  const actions = useBoardActions(props);
  const date =
    scope === 'deleted'
      ? when(board.deletedAt)
      : when(FEATURES.recordings ? board.lastSessionAt : board.savedAt);
  const open = scope !== 'deleted';
  const meta = [
    board.collectionTitle,
    board.ownerName ? `${board.ownerName}’s board` : null,
    scope === 'deleted'
      ? date
        ? `Deleted ${date}`
        : null
      : FEATURES.recordings
        ? recordingsText(board.sessionCount)
        : `Created ${date}`,
  ]
    .filter(Boolean)
    .join(' · ');
  const picture = <BoardCover title={board.title} previewUrl={board.previewUrl} />;
  return (
    <li className="group relative min-w-0 rounded-2xl border bg-card p-2 shadow-[0_2px_0_var(--border)] transition-shadow hover:shadow-md">
      {open ? (
        <Link
          href={`/b/${board.id}`}
          aria-label={`Open ${board.title}`}
          className="block rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {picture}
        </Link>
      ) : (
        picture
      )}
      <div
        className={cn(
          'mt-2 flex items-center gap-1 px-1 pb-1',
          scope !== 'owned' && 'flex-wrap justify-between',
        )}
      >
        <div className="min-w-0 flex-1 basis-24">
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
              {scope === 'owned' && (
                <>
                  <Users className="size-3" /> {board.memberCount}
                </>
              )}
            </span>
            <span className="truncate">{meta}</span>
          </span>
        </div>
        <div
          className={cn(
            'flex shrink-0 items-center gap-1 empty:hidden',
            scope !== 'deleted' && 'absolute top-3 right-3 rounded-xl border bg-card shadow-xs',
          )}
        >
          {actions.controls}
        </div>
      </div>
      {actions.dialogs}
    </li>
  );
}

/** What you can do with a board in a list: per scope, plus the rename and delete dialogs. */
function useBoardActions({ board, scope, onGone, onChanged, insideSharedCollection }: ItemProps) {
  const router = useRouter();
  const me = useAccount();
  const [copying, setCopying] = useState(false);
  const copyDialog = copying && (
    <CopyDialog
      source={board}
      clone={scope === 'shared'}
      guest={!me}
      close={() => setCopying(false)}
    />
  );
  const [restoring, setRestoring] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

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
      window.dispatchEvent(new Event('mentroo:collections'));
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

  const more = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-lg"
          className="pointer-coarse:size-11"
          disabled={busy}
          aria-label={`More for ${board.title}`}
        >
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="min-w-44 pointer-coarse:[&_[role=menuitem]]:min-h-11"
      >
        {scope === 'shared' && board.allowCloning && (
          <DropdownMenuItem onSelect={() => setCopying(true)}>
            <CopyPlus /> Clone board
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          variant="destructive"
          className="min-h-10"
          onSelect={() => setConfirming(true)}
        >
          {scope === 'shared' ? (
            <>
              <LogOut /> Leave board
            </>
          ) : (
            <>
              <Trash2 /> Delete permanently
            </>
          )}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  if (insideSharedCollection)
    return {
      controls: board.allowCloning ? (
        <Button
          aria-label={`Clone ${board.title}`}
          title="Clone board"
          variant="ghost"
          size="icon-lg"
          className="pointer-coarse:size-11"
          onClick={() => setCopying(true)}
        >
          <CopyPlus />
        </Button>
      ) : null,
      dialogs: copyDialog,
    };
  if (scope === 'shared')
    return {
      controls: more,
      dialogs: (
        <>
          {copyDialog}
          <ConfirmDialog
            open={confirming}
            onOpenChange={setConfirming}
            title={`Leave “${board.title}”?`}
            message={
              FEATURES.recordings
                ? 'You won’t see it or its recordings any more. To come back, ask for a new invite link.'
                : 'This removes your individual invite. Access through a shared collection stays active.'
            }
            action="Leave"
            onConfirm={() =>
              me && letGo(() => api.removeMember(board.id, me.id), `You left “${board.title}”`)
            }
          />
        </>
      ),
    };
  if (scope === 'deleted')
    return {
      controls: (
        <>
          <Button
            variant="outline"
            size="sm"
            className="h-9 pointer-coarse:h-11"
            onClick={() => (board.collectionId ? setRestoring(true) : void restore())}
            disabled={busy}
          >
            {busy ? <Spinner /> : <RotateCcw />} Restore
          </Button>
          {more}
        </>
      ),
      dialogs: (
        <>
          <ConfirmDialog
            open={restoring}
            onOpenChange={setRestoring}
            title="Restore to collection?"
            message="This board will return to its collection. Everyone with access to the collection can open it again."
            action="Restore board"
            onConfirm={restore}
          />
          <ConfirmDialog
            open={confirming}
            onOpenChange={setConfirming}
            title={`Permanently delete “${board.title}”?`}
            message={
              FEATURES.recordings
                ? 'The board and its recordings are erased now. This can’t be undone.'
                : 'This board and all its contents will be erased permanently.'
            }
            action="Delete permanently"
            onConfirm={() => letGo(() => api.eraseBoard(board.id), `Erased “${board.title}”`)}
          />
        </>
      ),
    };

  return {
    controls: (
      <BoardActionsMenu
        board={board}
        mode="owned"
        onGone={onGone}
        onRenamed={(title) => onChanged({ ...board, title })}
      />
    ),
    dialogs: null,
  };
}
