'use client';

import { CloudUpload, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { PlaceIcon } from '@/components/books/book-cover';
import { ConfirmDialog, NameDialog } from '@/components/local/dialogs';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { moveBoard } from '@/lib/local/move';
import { deleteBoard, type LocalBoard, updateBoard } from '@/lib/local/store';
import { cn } from '@/lib/utils';
import { useAccount } from './app-shell';
import { when } from './board-list';
import { boardsChanged } from './sidebar';

/**
 * Boards kept on this device, in the same lists as the account's: a card or a row, with
 * Move to account (signed in), Rename and Delete.
 */

const href = (b: LocalBoard) => `/local/board?id=${b.id}`;
const edited = (b: LocalBoard) => `Edited ${when(new Date(b.updatedAt).toISOString())}`;

function Initial({ title }: { title: string }) {
  return (
    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-secondary font-medium text-secondary-foreground text-sm">
      {title.slice(0, 1).toUpperCase()}
    </span>
  );
}

function useDeviceBoardActions(board: LocalBoard) {
  const me = useAccount();
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [moving, setMoving] = useState(false);

  const move = async () => {
    if (!me || moving) return;
    setMoving(true);
    const id = toast.loading(`Moving “${board.title}”…`);
    try {
      const to = await moveBoard(board, me.id);
      boardsChanged();
      toast.success(`“${board.title}” is in your account`, {
        id,
        action: { label: 'Open', onClick: () => window.location.assign(`/b/${to}`) },
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `“${board.title}” couldn’t move.`, {
        id,
        description: 'It’s still here, on this device.',
      });
    } finally {
      setMoving(false);
    }
  };

  return {
    controls: (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`More for ${board.title}`}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-44">
          {me && (
            <DropdownMenuItem disabled={moving} onSelect={() => void move()}>
              <CloudUpload /> Move to account
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={() => setRenaming(true)}>
            <Pencil /> Rename
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(true)}>
            <Trash2 /> Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    ),
    dialogs: (
      <>
        <NameDialog
          open={renaming}
          onOpenChange={setRenaming}
          title="Rename board"
          value={board.title}
          onSave={(title) => updateBoard(board.id, { title })}
        />
        <ConfirmDialog
          open={deleting}
          onOpenChange={setDeleting}
          title={`Delete “${board.title}”?`}
          message="It’s erased from this device. This can’t be undone."
          action="Delete"
          onConfirm={async () => {
            await deleteBoard(board.id);
            toast.success(`Deleted “${board.title}”`);
          }}
        />
      </>
    ),
    moving,
  };
}

export function DeviceBoardTile({
  board,
  previewUrl,
}: {
  board: LocalBoard;
  previewUrl: string | undefined;
}) {
  const actions = useDeviceBoardActions(board);
  return (
    <li className="group relative">
      <a
        href={href(board)}
        className="block rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span
          className={cn(
            'relative block aspect-[16/10] overflow-hidden rounded-xl border shadow-xs transition-[box-shadow,transform] group-hover:-translate-y-0.5 group-hover:shadow-md',
            previewUrl ? 'bg-[#fcfbf8]' : 'canvas-dots bg-muted/50',
          )}
        >
          {previewUrl ? (
            // biome-ignore lint/performance/noImgElement: a picture kept on this device
            <img src={previewUrl} alt="" className="size-full object-contain p-2" />
          ) : (
            <span className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-muted-foreground">
              <Initial title={board.title} />
              <span className="text-xs">Nothing drawn yet</span>
            </span>
          )}
        </span>
      </a>
      <div className="mt-2.5 flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <a
              href={href(board)}
              className="min-w-0 flex-1 truncate font-medium text-sm"
              title={board.title}
            >
              {board.title}
            </a>
            <PlaceIcon place="device" />
          </div>
          <span className="block truncate text-muted-foreground text-xs">
            {actions.moving ? 'Moving to your account…' : edited(board)}
          </span>
        </div>
        <div className="-mt-0.5 flex shrink-0 items-center gap-1">{actions.controls}</div>
      </div>
      {actions.dialogs}
    </li>
  );
}

export function DeviceBoardRow({ board }: { board: LocalBoard }) {
  const actions = useDeviceBoardActions(board);
  return (
    <li className="group relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 border-b px-4 py-3 last:border-b-0 hover:bg-accent/40 md:grid-cols-[minmax(0,1fr)_4.5rem_5rem_7rem_8.5rem]">
      <div className="flex min-w-0 items-center gap-3">
        <Initial title={board.title} />
        <div className="min-w-0">
          <span className="flex items-center gap-1.5">
            <a
              href={href(board)}
              className="block truncate font-medium after:absolute after:inset-0"
            >
              {board.title}
            </a>
            <PlaceIcon place="device" />
          </span>
          <span className="block truncate text-muted-foreground text-xs">
            {actions.moving ? 'Moving to your account…' : edited(board)}
          </span>
        </div>
      </div>
      <span className="hidden text-muted-foreground text-sm md:block">—</span>
      <span className="hidden text-muted-foreground text-sm md:block">—</span>
      <span className="hidden text-muted-foreground text-sm md:block">—</span>
      <div className="relative z-10 flex items-center justify-end gap-1">{actions.controls}</div>
      {actions.dialogs}
    </li>
  );
}
