'use client';

import {
  ChevronRight,
  CloudUpload,
  CopyPlus,
  FolderOpen,
  FolderPlus,
  LogOut,
  MoreHorizontal,
  Pencil,
  Plus,
  Share2,
  Trash2,
} from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Agreement } from '@/components/agreement';
import { useAccount, useBoardDestination, useNewBoard } from '@/components/app/app-shell';
import { useBoardsChanged } from '@/components/app/board-events';
import { BoardTile } from '@/components/app/board-list';
import { AddBoard, ShareCollection } from '@/components/app/collection-dialogs';
import { CopyDialog } from '@/components/app/copy-dialog';
import { DeviceBoardTile } from '@/components/app/device-boards';
import { useCaptcha } from '@/components/captcha';
import { LoadMore } from '@/components/load-more';
import { useBlobUrls } from '@/components/local/blob-urls';
import { ConfirmDialog, NameDialog } from '@/components/local/dialogs';
import { MembersDialog } from '@/components/sharing/access';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Spinner } from '@/components/ui/spinner';
import { api } from '@/lib/api';
import {
  accessHint,
  accessLabel,
  collectionPath,
  deviceCollections,
  type Folder,
} from '@/lib/collections';
import {
  deleteCollection,
  getCollection,
  type LocalBoard,
  listBoards,
  onLocalChange,
  saveCollection,
} from '@/lib/local/store';
import { ensureGuestSession, supabase } from '@/lib/supabase';
import { usePages } from '@/lib/use-pages';

export default function Page() {
  return (
    <Suspense fallback={<Spinner />}>
      <CollectionRoute />
    </Suspense>
  );
}

function CollectionRoute() {
  const params = useSearchParams();
  const id = params.get('id') ?? '';
  const device = params.get('device') === '1';
  if (!/^[0-9a-f-]{36}$/i.test(id)) return <p className="p-6">Invalid collection link.</p>;
  return <CollectionPage key={id + device} id={id} device={device} />;
}

function CollectionPage({ id, device }: { id: string; device: boolean }) {
  const [folder, setFolder] = useState<Folder>();
  const [local, setLocal] = useState<LocalBoard[]>([]);
  const [error, setError] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [guest, setGuest] = useState(false);
  const [busy, setBusy] = useState(false);
  const params = useSearchParams();
  const [dialog, setDialog] = useState<
    'members' | 'share' | 'rename' | 'remove' | 'add' | 'move' | 'copy' | undefined
  >(params.get('members') === '1' ? 'members' : undefined);
  const me = useAccount();
  const newBoard = useNewBoard();
  const destination = useBoardDestination();
  const { widget, getToken } = useCaptcha();
  const previews = useBlobUrls(local, 'preview');
  const fetchPage = useCallback((cursor?: string) => api.boards({ collection: id, cursor }), [id]);
  const list = usePages(folder && !device ? fetchPage : null);
  const { reload } = list;
  const close = () => setDialog(undefined);
  const fail = useCallback(
    (err: unknown) =>
      setError(
        err instanceof Error && !(err instanceof TypeError)
          ? err.message
          : 'Reconnect to open this collection.',
      ),
    [],
  );
  const load = useCallback(async () => {
    if (device) {
      const boards = await listBoards();
      const c = (await deviceCollections(boards)).find((c) => c.id === id);
      if (!c) throw new Error('This collection is no longer on this device.');
      setFolder(c);
      setLocal(boards);
    } else {
      const token = new URLSearchParams(location.hash.slice(1)).get('i');
      if (token && !(await supabase().auth.getSession()).data.session) {
        setGuest(true);
        return;
      }
      const c = token ? await api.joinCollection(id, token) : await api.collection(id);
      if (token) history.replaceState(history.state, '', collectionPath(id));
      setFolder(c);
      setGuest(false);
    }
    setError('');
  }, [device, id]);
  useBoardsChanged(
    useCallback(() => {
      if (!device) {
        void load().catch(fail);
        void reload();
      }
    }, [device, load, fail, reload]),
  );
  useEffect(() => {
    const refresh = () => void load().catch(fail);
    refresh();
    if (device) return onLocalChange(refresh);
  }, [load, fail, device]);
  useEffect(() => {
    destination(folder?.owner && !error ? folder : undefined);
    return () => destination(undefined);
  }, [folder, destination, error]);
  useEffect(() => {
    if (!folder || device) return;
    const refresh = () => {
      void load().catch(fail);
      void reload();
    };
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [folder, device, load, fail, reload]);
  if (error)
    return (
      <div className="mx-auto grid max-w-md gap-5 p-8 text-center">
        <p role="alert">{error}</p>
        <Button onClick={() => location.reload()}>Try again</Button>
        <a href="/dashboard">Back to boards</a>
      </div>
    );
  if (guest)
    return (
      <div className="mx-auto mt-14 grid max-w-sm gap-4 rounded-2xl border bg-card p-6 text-center">
        <FolderOpen className="mx-auto size-10 text-brand" />
        <h1 className="font-heading text-2xl">Shared collection</h1>
        <p className="text-muted-foreground text-sm">
          Open all the boards in this collection as a guest.
        </p>
        <Agreement checked={agreed} onChange={setAgreed} disabled={busy} />
        {widget}
        <Button
          className="h-11"
          disabled={busy || !agreed}
          onClick={async () => {
            setBusy(true);
            try {
              const session = await ensureGuestSession(getToken);
              await api.acceptAgreement(session.user.id);
              await load();
            } catch (err) {
              fail(err);
            } finally {
              setBusy(false);
            }
          }}
        >
          Open collection
        </Button>
      </div>
    );
  if (!folder) return <Spinner className="mx-auto mt-20" />;
  const c = folder;
  const inside = local.filter((b) => b.collectionId === id);
  const home = c.owner || !me ? '/dashboard/collections' : '/dashboard/collections/shared';
  const report = (err: unknown) =>
    toast.error(err instanceof Error ? err.message : 'Something went wrong.');
  const changed = (next: Folder) => {
    setFolder(next);
    void reload();
  };
  async function remove() {
    try {
      if (device) await deleteCollection(id);
      else if (c.owner) await api.deleteCollection(id);
      else await api.leaveCollection(id);
      window.location.assign(c.owner ? '/dashboard' : home);
    } catch (err) {
      report(err);
    }
  }
  async function move() {
    if (!me || busy) return;
    setBusy(true);
    try {
      const { moveAll, moveDestination } = await import('@/lib/local/move');
      const dest = await moveDestination(id, me.id);
      const result = await moveAll({ boards: inside, books: [] }, me.id);
      if (result.failed.length)
        throw new Error(
          `${result.failed.length} board(s) stayed on this device. ${result.failed[0]?.reason}`,
        );
      await deleteCollection(id, true);
      window.location.assign(collectionPath(dest.id));
    } catch (err) {
      report(err);
      setBusy(false);
    }
  }
  const empty = device ? !inside.length : list.items?.length === 0;
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-8 sm:py-9 lg:px-12">
      <a
        className="inline-flex min-h-10 items-center gap-1 text-muted-foreground text-sm hover:text-brand"
        href={home}
      >
        {c.owner || !me ? 'My collections' : 'Shared with me'} <ChevronRight className="size-4" />{' '}
        Collection
      </a>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4 border-b pb-5">
        <div className="min-w-0 flex-auto">
          <h1 className="[overflow-wrap:anywhere] font-heading font-medium text-3xl tracking-tight sm:text-4xl">
            {c.title}
          </h1>
          <p className="mt-2 text-muted-foreground text-sm [overflow-wrap:anywhere]">
            {c.boardCount} {c.boardCount === 1 ? 'board' : 'boards'} ·{' '}
            {c.owner ? '' : `${c.ownerName} · `}
            {accessLabel(c)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 max-[360px]:gap-1">
          {c.owner ? (
            <>
              <Button className="h-11 rounded-xl" onClick={newBoard}>
                <Plus />
                New board
              </Button>
              <Button
                className="h-11 rounded-xl"
                variant="outline"
                onClick={() => setDialog('add')}
              >
                <FolderPlus className="max-[360px]:hidden" />
                <span>
                  Add<span className="hidden sm:inline"> existing</span>
                </span>
              </Button>
              <Button
                variant="outline"
                aria-label="Share collection"
                className="h-11 min-w-11 rounded-xl"
                onClick={() => setDialog(device ? 'move' : 'share')}
              >
                <Share2 />
                <span className="hidden sm:inline">Share</span>
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-lg"
                    className="size-11"
                    aria-label="Collection options"
                  >
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  className="min-w-52 rounded-xl p-1.5 [&_[role=menuitem]]:min-h-11"
                >
                  <DropdownMenuGroup>
                    <DropdownMenuItem onSelect={() => setDialog('copy')}>
                      <CopyPlus />
                      Duplicate collection
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setDialog('rename')}>
                      <Pencil />
                      Rename collection
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" onSelect={() => setDialog('remove')}>
                      <Trash2 />
                      Delete collection
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          ) : (
            <>
              {c.allowCloning && (
                <Button className="h-11 rounded-xl" onClick={() => setDialog('copy')}>
                  <CopyPlus /> Clone collection
                </Button>
              )}
              <Button className="h-11" variant="outline" onClick={() => setDialog('remove')}>
                <LogOut />
                <span>
                  Leave<span className="max-[400px]:sr-only"> collection</span>
                </span>
              </Button>
            </>
          )}
        </div>
      </div>
      {busy && (
        <p role="status" className="mb-4 flex items-center gap-2">
          <Spinner />
          Moving boards to your account…
        </p>
      )}
      {dialog === 'move' && (
        <div className="mb-5 grid gap-3 rounded-xl border bg-card p-5 text-sm">
          <p>
            {me
              ? 'Move this collection and its boards into your account. Only you can open it until you share it.'
              : 'Sign in to move this collection to your account and share it.'}
          </p>
          <div className="flex gap-2">
            {me ? (
              <Button disabled={busy} onClick={move}>
                <CloudUpload />
                Move to account
              </Button>
            ) : (
              <Button asChild>
                <a href={`/login?next=${encodeURIComponent(collectionPath(id, true))}`}>Sign in</a>
              </Button>
            )}
            <Button variant="ghost" onClick={close}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      {list.error ? (
        <Button onClick={reload} variant="outline">
          Couldn’t load boards. Retry
        </Button>
      ) : empty ? (
        <div className="rounded-3xl border bg-card bg-[radial-gradient(ellipse_at_top,var(--secondary),transparent_72%)] px-6 py-16 text-center shadow-xs">
          <FolderOpen className="mx-auto mb-4 size-12 text-brand stroke-[1.5]" />
          <h2 className="font-heading font-medium text-2xl">
            {c.owner ? 'Start your collection' : 'No boards yet'}
          </h2>
          <p className="mx-auto mt-2 max-w-sm text-balance text-muted-foreground text-sm">
            {c.owner
              ? 'Create a board or add one you already have.'
              : 'Boards will appear here as the owner adds them.'}{' '}
            {c.owner && (c.hasInvites || c.sharing !== 'private') && accessHint(c)}
          </p>
        </div>
      ) : !device && !list.items ? (
        <Spinner />
      ) : (
        <ul className="grid grid-cols-1 gap-4 min-[360px]:grid-cols-2 sm:gap-5 lg:grid-cols-3 xl:grid-cols-4">
          {device
            ? inside.map((b) => (
                <DeviceBoardTile key={b.id} board={b} previewUrl={previews.get(b.id)} />
              ))
            : list.items?.map((b) => (
                <BoardTile
                  key={b.id}
                  board={b}
                  scope={c.owner ? 'owned' : 'shared'}
                  insideSharedCollection={!c.owner}
                  onGone={() => changed({ ...c, boardCount: Math.max(0, c.boardCount - 1) })}
                  onChanged={() => void reload()}
                />
              ))}
        </ul>
      )}
      <LoadMore
        hasMore={list.hasMore && !list.error}
        loading={list.loadingMore}
        onLoad={list.loadMore}
      />
      {dialog === 'copy' && (
        <CopyDialog
          collection
          device={device}
          source={c}
          clone={!c.owner}
          guest={!device && !me}
          close={close}
        />
      )}
      {dialog === 'members' && c.owner && !device && (
        <MembersDialog
          target={{ kind: 'collection', item: c, changed }}
          close={() => {
            close();
            history.replaceState(history.state, '', collectionPath(id));
          }}
        />
      )}
      {dialog === 'share' && <ShareCollection folder={c} close={close} changed={changed} />}
      {dialog === 'add' && <AddBoard folder={c} local={local} close={close} changed={changed} />}
      <NameDialog
        open={dialog === 'rename'}
        onOpenChange={close}
        title="Rename collection"
        value={c.title}
        onSave={async (title) => {
          try {
            if (device) {
              const existing = await getCollection(id);
              if (existing) await saveCollection({ ...existing, title });
            } else setFolder(await api.updateCollection(id, { title }));
          } catch (err) {
            report(err);
          }
        }}
      />
      <ConfirmDialog
        open={dialog === 'remove'}
        onOpenChange={close}
        title={c.owner ? 'Delete collection?' : 'Leave collection?'}
        message={
          c.owner
            ? 'All boards will return to My boards. The collection link stops working. Individual board invites stay active.'
            : 'You’ll lose access through this collection. Separate board invitations stay active.'
        }
        action={c.owner ? 'Delete collection' : 'Leave collection'}
        onConfirm={remove}
      />
    </div>
  );
}
