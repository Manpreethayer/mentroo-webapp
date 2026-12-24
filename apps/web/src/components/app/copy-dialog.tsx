'use client';

import { LIMITS, truncateText } from '@mentroo/shared/constants';
import { CopyPlus } from 'lucide-react';
import { useState } from 'react';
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
import { api } from '@/lib/api';
import { collectionPath } from '@/lib/collections';
import { duplicateDevice } from '@/lib/local/duplicate';

export function CopyDialog({
  source,
  collection = false,
  device = false,
  clone = false,
  guest = false,
  close,
}: {
  source: { id: string; title: string };
  collection?: boolean;
  device?: boolean;
  clone?: boolean;
  guest?: boolean;
  close: () => void;
}) {
  const [title, setTitle] = useState(() =>
    truncateText(`Copy of ${source.title}`, LIMITS.boardTitle),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const kind = collection ? 'collections' : 'boards';
  const action = clone ? 'Clone' : 'Duplicate';
  const label = `${action} ${collection ? 'collection' : 'board'}`;
  async function submit() {
    if (busy || !title.trim()) return;
    setBusy(true);
    setError('');
    try {
      const { id } = device
        ? await duplicateDevice(kind, source.id, title.trim())
        : await api.copy(kind, source.id, title.trim());
      window.location.assign(
        collection ? collectionPath(id, device) : device ? `/local/board?id=${id}` : `/b/${id}`,
      );
    } catch (e) {
      setBusy(false);
      setError(
        e instanceof TypeError
          ? 'Reconnect and try again.'
          : e instanceof Error
            ? e.message
            : 'Could not make a copy.',
      );
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!busy && !open) close();
      }}
    >
      <DialogContent showCloseButton={!busy} className="max-h-[92dvh] overflow-y-auto">
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!guest) void submit();
          }}
        >
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CopyPlus className="size-5 text-brand" />
              {label}
            </DialogTitle>
            <DialogDescription>
              {guest ? 'Sign in to make a private copy. ' : ''}
              {collection ? 'All boards, drawings and images' : 'Drawings and images'} will be
              copied to {device ? 'this device' : collection ? 'My collections' : 'My boards'}.
              {device ? ' The copy stays in this browser.' : ' Only you can open the copy.'} Changes
              stay separate.
            </DialogDescription>
          </DialogHeader>
          {!guest && (
            <label htmlFor="copy-title" className="grid gap-2 font-medium">
              Name of copy
              <LimitedInput
                limit={LIMITS.boardTitle}
                id="copy-title"
                autoFocus
                onFocus={(e) => e.target.select()}
                value={title}
                onValueChange={setTitle}
                disabled={busy}
                className="h-11 text-base"
              />
            </label>
          )}
          {error && (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button className="h-11" type="button" variant="ghost" disabled={busy} onClick={close}>
              Cancel
            </Button>
            {guest ? (
              <Button asChild>
                <a href={`/login?next=${encodeURIComponent(location.pathname + location.search)}`}>
                  Sign in to clone
                </a>
              </Button>
            ) : (
              <Button className="h-11" disabled={busy || !title.trim()}>
                {busy ? (
                  <>
                    <Spinner />
                    Copying…
                  </>
                ) : (
                  action
                )}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
