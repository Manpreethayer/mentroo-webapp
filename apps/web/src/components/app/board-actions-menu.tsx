'use client';

import type { Board, BoardSummary } from '@mentroo/shared';
import { FEATURES, LIMITS } from '@mentroo/shared/constants';
import {
  CloudUpload,
  CopyPlus,
  ExternalLink,
  FolderInput,
  ListMinus,
  MoreHorizontal,
  Pencil,
  Share2,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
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
import { api } from '@/lib/api';
import { moveBoard } from '@/lib/local/move';
import { deleteBoard, getBoard, updateBoard } from '@/lib/local/store';
import { cn } from '@/lib/utils';
import { boardsChanged } from './board-events';
import { MoveDialog } from './collections';
import { CopyDialog } from './copy-dialog';

type Action = 'rename' | 'copy' | 'file' | 'delete';
type Props = {
  board: Pick<BoardSummary, 'id' | 'title' | 'collectionId' | 'allowCloning'>;
  mode: 'owned' | 'shared' | 'device' | 'book';
  accountId?: string;
  recent?: { href: string; active: boolean; remove: () => void };
  onRenamed?: (title: string) => void;
  onGone?: () => void;
  onMoving?: (moving: boolean) => void;
};

// The dashboard and Recent share the same mutations and confirmation dialogs.
// Recent never offers "Leave". Hiding a shortcut must preserve access.
export function BoardActionsMenu({
  board,
  mode,
  accountId,
  recent,
  onRenamed,
  onGone,
  onMoving,
}: Props) {
  const [action, setAction] = useState<Action>();
  const [managed, setManaged] = useState<Board | null>(null);
  const [busy, setBusy] = useState(false);
  const close = () => setAction(undefined);
  const device = mode === 'device';
  const owned = mode === 'owned';
  const editable = owned || device;

  async function share() {
    setBusy(true);
    try {
      const full = await api.board(board.id);
      if (full.role !== 'owner') return toast.error('Only the owner can share this board.');
      setManaged(full);
    } catch {
      toast.error('Could not open sharing. Try again.');
    } finally {
      setBusy(false);
    }
  }

  async function rename(title: string) {
    if (title === board.title) return;
    if (device) await updateBoard(board.id, { title });
    else {
      await api.renameBoard(board.id, title);
      boardsChanged({ id: board.id, title });
    }
    onRenamed?.(title);
  }

  async function remove() {
    try {
      if (device) {
        await deleteBoard(board.id);
        toast.success(`Deleted “${board.title}”`);
      } else {
        await api.archiveBoard(board.id);
        onGone?.();
        boardsChanged();
        window.dispatchEvent(new Event('mentroo:collections'));
        toast.success(`Deleted “${board.title}”`, {
          duration: 10_000,
          action: {
            label: 'Undo',
            onClick: () =>
              void api.restoreBoard(board.id).then(
                () => {
                  boardsChanged();
                  window.dispatchEvent(new Event('mentroo:collections'));
                },
                () => toast.error('Could not bring the board back.'),
              ),
          },
        });
      }
      if (recent?.active) window.location.assign('/dashboard');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete the board.');
    }
  }

  async function move() {
    if (!accountId || busy) return;
    setBusy(true);
    onMoving?.(true);
    const id = toast.loading(`Moving “${board.title}”…`);
    try {
      const local = await getBoard(board.id);
      if (!local) throw new Error('This board is no longer on this device.');
      const to = await moveBoard(local, accountId);
      boardsChanged();
      toast.success(`“${local.title}” is in your account`, {
        id,
        action: { label: 'Open', onClick: () => window.location.assign(`/b/${to}`) },
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `“${board.title}” couldn’t move.`, {
        id,
        description: 'Check your device boards and try again.',
      });
    } finally {
      setBusy(false);
      onMoving?.(false);
    }
  }

  return (
    <>
      {owned && !recent && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Share ${board.title}`}
          disabled={busy}
          onClick={share}
          className="hidden size-9 md:inline-flex"
          title="Share"
        >
          <Share2 />
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-lg"
            disabled={busy}
            className={cn(
              'pointer-coarse:size-11',
              recent && 'recent-trigger size-8 max-md:size-11',
            )}
            aria-label={recent ? `Recent actions for ${board.title}` : `More for ${board.title}`}
          >
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-48 max-md:[&_[role=menuitem]]:min-h-11">
          <DropdownMenuGroup>
            {recent && (
              <DropdownMenuItem asChild>
                <a href={recent.href} target="_blank" rel="noopener noreferrer">
                  <ExternalLink /> Open in new tab
                </a>
              </DropdownMenuItem>
            )}
            {device && accountId && (
              <DropdownMenuItem onSelect={move}>
                <CloudUpload /> Move to account
              </DropdownMenuItem>
            )}
            {(editable || (mode === 'shared' && board.allowCloning)) && (
              <DropdownMenuItem onSelect={() => setAction('copy')}>
                <CopyPlus /> {mode === 'shared' ? 'Clone board' : 'Duplicate board'}
              </DropdownMenuItem>
            )}
            {editable && (
              <DropdownMenuItem onSelect={() => setAction('file')}>
                <FolderInput /> Move to collection
              </DropdownMenuItem>
            )}
            {owned && (
              <DropdownMenuItem onSelect={share}>
                <Share2 /> Share
              </DropdownMenuItem>
            )}
            {editable && (
              <DropdownMenuItem onSelect={() => setAction('rename')}>
                <Pencil /> Rename
              </DropdownMenuItem>
            )}
          </DropdownMenuGroup>
          {recent && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuItem onSelect={recent.remove}>
                  <ListMinus /> Remove from Recent
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </>
          )}
          {editable && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuItem variant="destructive" onSelect={() => setAction('delete')}>
                  <Trash2 /> {device ? 'Delete permanently' : 'Delete'}
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {action === 'copy' && (
        <CopyDialog device={device} clone={mode === 'shared'} source={board} close={close} />
      )}
      {action === 'file' && (
        <MoveDialog
          device={device}
          board={board}
          close={close}
          onMoved={(folder) => {
            if (!device)
              boardsChanged({
                id: board.id,
                collection: folder && { id: folder.id, title: folder.title },
              });
          }}
        />
      )}
      {managed && (
        <MembersDialog
          target={{ kind: 'board', item: managed, changed: setManaged }}
          close={() => {
            setManaged(null);
            boardsChanged();
          }}
        />
      )}
      {action === 'rename' && (
        <NameDialog
          open
          onOpenChange={close}
          title="Rename board"
          value={board.title}
          onSave={rename}
        />
      )}
      {action === 'delete' && (
        <ConfirmDialog
          open
          onOpenChange={close}
          title={device ? `Delete “${board.title}”?` : `Move “${board.title}” to Deleted?`}
          message={
            device
              ? 'This board is saved only in this browser. You won’t be able to restore it from Deleted.'
              : FEATURES.recordings
                ? 'It leaves your boards, and anyone you invited loses access to it and its recordings. You can restore it from Deleted.'
                : `Everyone loses access to this board. You can restore it from Deleted for ${LIMITS.deletedBoardDays} days.`
          }
          action={device ? 'Delete permanently' : 'Delete'}
          onConfirm={remove}
        />
      )}
    </>
  );
}
