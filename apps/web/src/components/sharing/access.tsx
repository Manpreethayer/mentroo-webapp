'use client';

import type { AccessMember, Board, Collection } from '@mentroo/shared';
import { RefreshCw } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useState } from 'react';
import { toast } from 'sonner';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';

export type Target =
  | { kind: 'board'; item: Board; changed: (board: Board) => void }
  | { kind: 'collection'; item: Collection; changed: (folder: Collection) => void };

export const MembersDialog = dynamic(() => import('./members'), { ssr: false });

export function ResetInvite({ target }: { target: Target }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className="size-11"
        aria-label="Reset invite link"
        title="Reset invite link"
        onClick={() => setOpen(true)}
      >
        <RefreshCw />
      </Button>
      {open && <ConfirmAccess target={target} action="reset" close={() => setOpen(false)} />}
    </>
  );
}

export type AccessAction =
  | 'reset'
  | 'revoke'
  | (Pick<AccessMember, 'id' | 'name'> & Partial<Pick<AccessMember, 'viaBoard' | 'viaCollection'>>);

export function ConfirmAccess({
  target,
  action,
  close,
  done,
}: {
  target: Target;
  action: AccessAction;
  close: () => void;
  done?: () => void;
}) {
  const [busy, setBusy] = useState(false);

  const [error, setError] = useState('');
  const folder =
    target.kind === 'board' && target.item.collection?.shared ? target.item.collection : null;
  const member = typeof action === 'object' ? action : null;
  const label =
    action === 'reset'
      ? 'Reset link'
      : action === 'revoke'
        ? folder
          ? 'Move out and revoke'
          : 'Revoke all access'
        : 'Remove';
  async function apply() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (action === 'reset') {
        if (target.kind === 'board') target.changed(await api.resetInvite(target.item.id));
        else target.changed(await api.resetCollectionInvite(target.item.id));
        toast.success(
          target.kind === 'board' && target.item.kind === 'reading'
            ? 'Link reset. Existing readers keep access.'
            : 'Link reset. Email invitations still work.',
        );
      } else if (action === 'revoke') {
        if (target.kind === 'board')
          target.changed(await api.revokeBoard(target.item.id, folder?.id ?? null));
        else target.changed(await api.revokeCollection(target.item.id));
        toast.success(
          target.kind === 'board'
            ? 'Board invites and member access revoked.'
            : 'Collection is now private.',
        );
      } else {
        if (target.kind === 'board' && target.item.kind === 'reading')
          await api.removeMember(target.item.id, action.id);
        else await api.removeGrant(target.kind, target.item.id, action.id);
        toast.success('Access removed.');
      }
      done?.();
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not change access. Try again.');
      setBusy(false);
    }
  }
  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <AlertDialogContent className="max-h-[94dvh] w-[calc(100%-2rem)] overflow-y-auto [overflow-wrap:anywhere]">
        <AlertDialogHeader>
          <AlertDialogTitle>
            {member
              ? `Remove ${member.name}?`
              : action === 'reset'
                ? 'Reset invite link?'
                : `Revoke all ${target.kind} access?`}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {action === 'reset' ? (
              target.kind === 'board' && target.item.kind === 'reading' ? (
                'Old links will stop working. Existing readers keep access.'
              ) : (
                'Old links and QR codes will stop working. Link visitors will lose access immediately. People invited by email keep their roles.'
              )
            ) : action === 'revoke' ? (
              <>
                {folder && (
                  <>
                    This moves “{target.item.title}” out of “{folder.title}” into My boards.{' '}
                  </>
                )}
                {target.kind === 'board'
                  ? 'All other members lose board access. The old link and QR codes expire.'
                  : 'The collection becomes private. Members lose collection access and old invites expire. Separate board invites stay active.'}{' '}
                Existing copies and separate portfolio listings stay available.
              </>
            ) : (
              <>
                {target.kind === 'collection'
                  ? 'Separate board access stays active.'
                  : 'Any access through a collection still applies.'}
                {target.item.inviteUrl && ' They can still use the shared link.'}
              </>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel className="h-11" disabled={busy}>
            Cancel
          </AlertDialogCancel>
          <Button
            className="h-11"
            variant={action === 'reset' ? 'default' : 'destructive'}
            disabled={busy}
            onClick={apply}
          >
            {busy ? 'Updating…' : label}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
