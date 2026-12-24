'use client';

import { FEATURES, LIMITS } from '@mentroo/shared/constants';
import { Cloud, Mic, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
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
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { LimitedInput } from '@/components/ui/limited-input';
import { Spinner } from '@/components/ui/spinner';
import { moveBoard, moveBook } from '@/lib/local/move';
import { getBoard, getBook } from '@/lib/local/store';
import { accountUrl, useAccount } from './account';

export function ConfirmDialog({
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

export function NameDialog({
  open,
  onOpenChange,
  title,
  value,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  value: string;
  onSave: (name: string) => Promise<void> | void;
}) {
  const [name, setName] = useState(value);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) setName(value);
  }, [open, value]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const v = name.trim();
            if (!v || busy) return;
            setBusy(true);
            try {
              await onSave(v);
              onOpenChange(false);
            } catch (err) {
              toast.error(err instanceof Error ? err.message : 'Could not save the name.');
            } finally {
              setBusy(false);
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
          <LimitedInput
            limit={LIMITS.boardTitle}
            aria-label="Name"
            value={name}
            onValueChange={setName}
            autoFocus
          />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !name.trim()}>
              {busy && <Spinner />} Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Sharing, calls and use on other devices need an account. What's on this device stays here
 * until you choose otherwise.
 */
/**
 * Share needs an account. Signed out: what an account adds, and Sign in (which brings you back
 * here). Signed in: the board or book moves into your account, then opens there to share.
 */
export function SignInToShare({
  open,
  onOpenChange,
  what,
  id,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  what: 'board' | 'book';
  /** The board or book on this device. */
  id: string;
}) {
  const account = useAccount();
  const noun = what === 'book' ? 'PDF' : 'board';
  const [moving, setMoving] = useState<number | null>(null);
  const next = typeof location === 'undefined' ? '/dashboard' : location.pathname + location.search;

  const move = async () => {
    if (!account || moving !== null) return;
    setMoving(0);
    try {
      let to: string;
      if (what === 'board') {
        const board = await getBoard(id);
        if (!board) throw new Error('This board isn’t on this device any more.');
        to = await moveBoard(board, account.id);
      } else {
        const book = await getBook(id);
        if (!book) throw new Error('This PDF isn’t on this device any more.');
        to = await moveBook(book, account.id, setMoving);
      }
      window.location.assign(accountUrl(what, to));
    } catch (err) {
      setMoving(null);
      toast.error(err instanceof Error ? err.message : `The ${noun} could not be moved.`, {
        description: 'It’s still here, on this device.',
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => moving === null && onOpenChange(o)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{account ? 'Move to your account' : 'Share with an account'}</DialogTitle>
          <DialogDescription>
            {account
              ? `To share it, this ${noun} moves from this device into your account. Then you can:`
              : `This ${noun} is private, on this device. A free account lets you:`}
          </DialogDescription>
        </DialogHeader>
        <ul className="grid gap-2.5 text-sm">
          <li className="flex gap-2.5">
            <Users className="mt-0.5 size-4 shrink-0 text-brand" />
            {what === 'board'
              ? 'Invite people to draw with you, live'
              : 'Read it with others, page by page'}
          </li>
          {FEATURES.audioCalls && FEATURES.recordings && (
            <li className="flex gap-2.5">
              <Mic className="mt-0.5 size-4 shrink-0 text-brand" />
              Talk on a call and record it to watch later
            </li>
          )}
          <li className="flex gap-2.5">
            <Cloud className="mt-0.5 size-4 shrink-0 text-brand" />
            Use it from any browser or device
          </li>
        </ul>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={moving !== null}>
            Not now
          </Button>
          {account ? (
            <Button onClick={move} disabled={moving !== null}>
              {moving !== null ? (
                <>
                  <Spinner />
                  {what === 'book' && moving > 0
                    ? `Uploading ${Math.round(moving * 100)}%`
                    : 'Moving…'}
                </>
              ) : (
                'Move and share'
              )}
            </Button>
          ) : (
            <Button asChild disabled={account === undefined}>
              <a href={`/login?next=${encodeURIComponent(next)}`}>Sign in</a>
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
