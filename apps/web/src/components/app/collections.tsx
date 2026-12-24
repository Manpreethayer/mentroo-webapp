'use client';

import { LIMITS } from '@mentroo/shared/constants';
import { ChevronRight, FolderOpen, FolderPlus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useBlobUrls } from '@/components/local/blob-urls';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { LimitedInput } from '@/components/ui/limited-input';
import { Spinner } from '@/components/ui/spinner';
import { useOnline } from '@/hooks/use-online';
import { api } from '@/lib/api';
import {
  accessHint,
  accessLabel,
  collectionPath,
  deviceCollections,
  type Folder,
  moveInto,
  newCollection,
} from '@/lib/collections';
import { onLocalChange } from '@/lib/local/store';
import { cn } from '@/lib/utils';
import { useAccount } from './app-shell';
import { SignInPrompt } from './sign-in-prompt';

export function CollectionShelf({ scope }: { scope: 'owned' | 'shared' }) {
  const me = useAccount();
  const online = useOnline();
  const cloud = !!me && online;
  const [loading, setLoading] = useState(true);
  const router = useRouter();
  const [folders, setFolders] = useState<Folder[]>([]);
  const previews = useBlobUrls(folders, 'preview');
  const [error, setError] = useState(false);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');

  useEffect(() => {
    let active = true;
    const load = async () => {
      const [remote, local] = await Promise.allSettled([
        cloud ? api.collections() : [],
        scope === 'owned' ? deviceCollections() : [],
      ]);
      if (!active) return;
      const items = [
        ...(remote.status === 'fulfilled'
          ? remote.value.filter((c) => c.owner === (scope === 'owned'))
          : []),
        ...(local.status === 'fulfilled' ? local.value : []),
      ];
      setFolders(items);
      setLoading(false);
      setError(remote.status === 'rejected' || local.status === 'rejected');
    };
    void load();
    const reload = () => void load();
    const off = onLocalChange(reload);
    window.addEventListener('focus', reload);
    window.addEventListener('mentroo:collections', reload);
    return () => {
      off();
      active = false;
      window.removeEventListener('focus', reload);
      window.removeEventListener('mentroo:collections', reload);
    };
  }, [cloud, scope]);

  async function create() {
    if (busy || !name.trim()) return;
    setBusy(true);
    try {
      const folder = await newCollection(name.trim(), !cloud);
      const url = collectionPath(folder.id, !cloud);
      if (cloud) router.push(url);
      else window.location.assign(url);
      setCreating(false);
      setName('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not create collection.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      aria-label="Collections"
      className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-8 sm:py-9 lg:px-12"
    >
      <div className="mb-3 flex min-h-11 items-center justify-between gap-2 sm:mb-4">
        <h1 className="font-heading font-medium text-3xl tracking-tight sm:text-4xl">
          Collections
        </h1>
        {scope === 'owned' && (
          <Button
            className="h-11 rounded-xl"
            aria-label="New collection"
            onClick={() => setCreating(true)}
          >
            <FolderPlus />
            <span className="max-[450px]:sr-only">New collection</span>
            <span aria-hidden className="min-[451px]:hidden">
              New
            </span>
          </Button>
        )}
      </div>
      <nav aria-label="Collection views" className="mb-6 flex gap-5 border-b">
        {(['owned', 'shared'] as const).map((view) => (
          <Link
            key={view}
            href={view === 'owned' ? '/dashboard/collections' : '/dashboard/collections/shared'}
            aria-current={view === scope ? 'page' : undefined}
            className="inline-flex min-h-12 items-center border-transparent border-b-2 px-1 font-medium text-muted-foreground text-sm hover:text-foreground aria-[current=page]:border-brand aria-[current=page]:text-foreground"
          >
            {view === 'owned' ? 'My collections' : 'Shared with me'}
          </Link>
        ))}
      </nav>
      {scope === 'shared' && !me ? (
        <SignInPrompt
          embedded
          title="Shared collections"
          icon={<FolderOpen />}
          message="Sign in to see collections shared with your account."
        />
      ) : me && !online ? (
        <p className="mb-4 text-muted-foreground text-sm">
          Reconnect to see your account collections.
        </p>
      ) : null}
      {loading ? (
        <Spinner className="mx-auto mt-14" />
      ) : (
        !error &&
        !folders.length &&
        (scope === 'owned' || cloud) && (
          <div className="rounded-3xl border bg-card bg-[radial-gradient(ellipse_at_top,var(--secondary),transparent_72%)] px-5 py-14 text-center shadow-xs sm:py-20">
            <FolderOpen className="mx-auto mb-5 size-12 text-brand stroke-[1.5]" />
            <h2 className="font-heading font-medium text-2xl tracking-tight">
              {scope === 'owned' ? 'Group related boards' : 'No shared collections yet'}
            </h2>
            <p className="mx-auto mt-2 max-w-sm text-balance text-muted-foreground text-sm">
              {scope === 'owned'
                ? cloud
                  ? 'Keep a project or course together and share every board with one link.'
                  : 'Create a collection on this device. Sign in when you’re ready to share it.'
                : 'Open a collection invite to find it here.'}
            </p>
          </div>
        )
      )}
      {error && (
        <Button
          variant="ghost"
          onClick={() => window.dispatchEvent(new Event('mentroo:collections'))}
        >
          Couldn’t load collections. Retry
        </Button>
      )}
      {!!folders.length && (
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {folders.map((c) => (
            <a
              href={collectionPath(c.id, c.device)}
              key={c.id}
              className="group flex min-w-0 items-center gap-3 rounded-2xl border bg-card p-3.5 shadow-[0_2px_0_var(--border)] transition-shadow hover:shadow-md focus-visible:ring-2"
            >
              <span
                aria-hidden
                className="relative flex size-12 shrink-0 items-center justify-center rounded-xl bg-secondary text-brand"
              >
                <span className="absolute top-2 left-2 h-6 w-8 -rotate-12 rounded border border-brand/30 bg-brand-fill shadow-xs" />
                {c.previewUrl || previews.has(c.id) ? (
                  <>
                    {/* biome-ignore lint/performance/noImgElement: signed or local preview */}
                    <img
                      alt=""
                      loading="lazy"
                      decoding="async"
                      src={c.previewUrl ?? previews.get(c.id)}
                      className="relative h-7 w-10 rotate-6 rounded border bg-white object-contain shadow-xs"
                    />
                    <FolderOpen className="absolute -right-1 -bottom-1 size-5 fill-secondary" />
                  </>
                ) : (
                  <FolderOpen className="relative mt-1 size-8 fill-secondary stroke-[1.5]" />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span
                  title={c.title}
                  className="line-clamp-2 [overflow-wrap:anywhere] font-medium leading-snug"
                >
                  {c.title}
                </span>
                <span className="block truncate text-muted-foreground text-xs">
                  {c.boardCount} {c.boardCount === 1 ? 'board' : 'boards'} ·{' '}
                  {c.owner ? '' : `${c.ownerName} · `}
                  {accessLabel(c)}
                </span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground group-hover:text-brand" />
            </a>
          ))}
        </div>
      )}
      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-sm">
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              void create();
            }}
          >
            <DialogHeader>
              <DialogTitle>New collection</DialogTitle>
              <DialogDescription>
                {cloud
                  ? 'Group boards and share them with one link. Collections start private.'
                  : 'Keep related boards together on this device. Sign in to share them later.'}
              </DialogDescription>
            </DialogHeader>
            <LimitedInput
              limit={LIMITS.boardTitle}
              aria-label="Collection name"
              placeholder="e.g. System Design"
              className="h-12 text-base"
              value={name}
              onValueChange={setName}
              autoFocus
            />
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setCreating(false)}>
                Cancel
              </Button>
              <Button disabled={busy || !name.trim()}>Create collection</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}

export function MoveDialog({
  board,
  device = false,
  close,
  onMoved,
}: {
  board: { id: string; title: string; collectionId?: string | null };
  device?: boolean;
  close: () => void;
  onMoved: (folder: Folder | null) => void;
}) {
  const [folders, setFolders] = useState<Folder[]>([]);
  const [target, setTarget] = useState<Folder | null>();
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  useEffect(() => {
    const load = () =>
      void (device ? deviceCollections() : api.collections()).then(
        (items) => setFolders(items.filter((c) => c.owner && c.id !== board.collectionId)),
        () => toast.error('Couldn’t load collections.'),
      );
    load();
    if (device) return onLocalChange(load);
  }, [device, board.collectionId]);
  async function move() {
    setBusy(true);
    try {
      let folder = target;
      if (creating) {
        const c = await newCollection(name.trim(), device);
        folder = {
          ...c,
          allowCloning: false,
          sharing: 'private',
          boardCount: 0,
          owner: true,
          ownerName: 'You',
          inviteUrl: null,
          device,
        };
      }
      if (folder === undefined) return;
      await moveInto(board.id, device, folder);
      window.dispatchEvent(new Event('mentroo:collections'));
      toast.success(folder ? `Moved to ${folder.title}` : 'Moved to My boards');
      onMoved(folder);
      close();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not move board.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Move board</DialogTitle>
          <DialogDescription className="[overflow-wrap:anywhere]">
            Choose a home for “{board.title}”.{' '}
            {board.collectionId && 'Access through the old collection will end. '}Individual board
            links stay active.
          </DialogDescription>
        </DialogHeader>
        <div className="grid max-h-[38dvh] gap-1 overflow-auto">
          {board.collectionId && (
            <Button
              variant="outline"
              aria-pressed={!creating && target === null}
              className="h-11 justify-start aria-pressed:border-brand"
              onClick={() => {
                setTarget(null);
                setCreating(false);
              }}
            >
              My boards · No collection
            </Button>
          )}
          {folders.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={!creating && target === c}
              className={cn(
                'flex min-h-11 items-center justify-between gap-3 rounded-xl border px-3 text-left text-sm hover:bg-secondary aria-pressed:border-brand aria-pressed:bg-secondary',
              )}
              onClick={() => {
                setTarget(c);
                setCreating(false);
              }}
            >
              <span className="truncate">{c.title}</span>
              <span className="shrink-0 text-muted-foreground text-xs">{accessLabel(c)}</span>
            </button>
          ))}
          <Button variant="ghost" className="h-11 justify-start" onClick={() => setCreating(true)}>
            <FolderPlus />
            New collection
          </Button>
        </div>
        {creating ? (
          <LimitedInput
            limit={LIMITS.boardTitle}
            autoFocus
            aria-label="Collection name"
            placeholder="Collection name"
            value={name}
            onValueChange={setName}
          />
        ) : target ? (
          <p className="text-muted-foreground text-sm">{accessHint(target)}</p>
        ) : null}
        <DialogFooter>
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button
            disabled={busy || (creating ? !name.trim() : target === undefined)}
            onClick={move}
          >
            Move board
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
