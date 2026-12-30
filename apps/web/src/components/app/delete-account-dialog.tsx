'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { forgetMe } from '@/hooks/use-me';
import { api } from '@/lib/api';
import { clearLocalBoards } from '@/lib/local-boards';
import { supabase } from '@/lib/supabase';

const WORD = 'delete';

/** Deletes the account and everything in it. Typed, not just clicked: it can't be undone. */
export function DeleteAccountDialog({
  userId,
  open,
  onOpenChange,
}: {
  userId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);

  const confirmed = typed.trim().toLowerCase() === WORD;
  function changeOpen(next: boolean) {
    if (busy) return;
    setTyped('');
    onOpenChange(next);
  }

  async function remove(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !confirmed) return;
    setBusy(true);
    try {
      await api.deleteAccount(userId);
      // The account is gone on the server, so only this browser is left to clear.
      forgetMe();
      await supabase().auth.signOut({ scope: 'local' });
      await clearLocalBoards();
      location.replace('/');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete the account.');
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md" showCloseButton={!busy}>
        <form onSubmit={remove} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Delete your account?</DialogTitle>
            <DialogDescription>
              Your cloud boards, collections and page will be removed. People you invited will lose
              access. Device boards and independent copies remain. This can’t be undone.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="confirm-delete">Type “{WORD}” to confirm</Label>
            <Input
              id="confirm-delete"
              className="h-11 text-base"
              disabled={busy}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              className="h-11"
              disabled={busy}
              onClick={() => changeOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="destructive"
              className="h-11"
              disabled={busy || !confirmed}
            >
              {busy && <Spinner />} Delete account
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
