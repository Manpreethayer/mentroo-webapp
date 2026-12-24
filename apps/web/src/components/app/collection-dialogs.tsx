'use client';

import { useCallback, useState } from 'react';
import { toast } from 'sonner';
import { MembersDialog } from '@/components/sharing/access';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { api } from '@/lib/api';
import { accessHint, type Folder, moveInto } from '@/lib/collections';
import type { LocalBoard } from '@/lib/local/store';
import { usePages } from '@/lib/use-pages';

interface Props {
  folder: Folder;
  close: () => void;
  changed: (c: Folder) => void;
}

export function ShareCollection({ folder, close, changed }: Props) {
  return <MembersDialog target={{ kind: 'collection', item: folder, changed }} close={close} />;
}

export function AddBoard({ folder, local, close, changed }: Props & { local: LocalBoard[] }) {
  const fetchPage = useCallback(
    (cursor?: string) => api.boards({ collection: 'root', cursor }),
    [],
  );
  const list = usePages(folder.device ? null : fetchPage);
  const options = folder.device ? local.filter((b) => !b.collectionId) : list.items;
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  async function add() {
    setBusy(true);
    try {
      await moveInto(selected, !!folder.device, folder);
      changed({ ...folder, boardCount: folder.boardCount + 1 });
      close();
      toast.success('Board added');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not add board.');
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
          <DialogTitle>Add existing board</DialogTitle>
          <DialogDescription>
            Choose a board outside a collection{' '}
            {folder.device ? 'on this device' : 'in your account'}. {accessHint(folder)}
          </DialogDescription>
        </DialogHeader>
        <div className="grid max-h-[42dvh] gap-1 overflow-y-auto">
          {options?.map((b) => (
            <button
              type="button"
              key={b.id}
              aria-pressed={selected === b.id}
              className="min-h-11 truncate rounded-lg border px-3 text-left text-sm hover:bg-muted aria-pressed:border-brand aria-pressed:bg-secondary"
              onClick={() => setSelected(b.id)}
            >
              {b.title}
            </button>
          ))}
          {list.error ? (
            <Button variant="outline" onClick={list.reload}>
              Retry
            </Button>
          ) : !options ? (
            'Loading…'
          ) : !options.length ? (
            <p className="text-sm">
              No individual boards yet. Create a new board here or move one from another collection.
            </p>
          ) : (
            list.hasMore && (
              <Button variant="ghost" onClick={list.loadMore} disabled={list.loadingMore}>
                Show more
              </Button>
            )
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button className="h-11" disabled={!selected || busy} onClick={add}>
            Add board
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
