'use client';

import { FEATURES, LIMITS } from '@mentroo/shared/constants';
import { Cloud, HardDrive } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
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
import { LimitedInput } from '@/components/ui/limited-input';
import { Spinner } from '@/components/ui/spinner';
import { useOnline } from '@/hooks/use-online';
import { api } from '@/lib/api';
import { accessHint, type Folder } from '@/lib/collections';
import { cn } from '@/lib/utils';
import { boardsChanged } from './board-events';

/**
 * Name a board and go straight to it, the way "New chat" opens the chat. Signed in, it goes in
 * your account unless you keep it on this device; signed out, it's on this device.
 */
export function NewBoardDialog({
  open,
  onOpenChange,
  signedIn,
  folder,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  signedIn: boolean;
  folder?: Folder;
}) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [place, setPlace] = useState<'cloud' | 'device'>('cloud');
  const online = useOnline();
  const onDevice = folder ? !!folder.device : !signedIn || !online || place === 'device';
  useEffect(() => {
    if (!open) setPlace('cloud');
    else if (!online) setPlace('device');
  }, [open, online]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    const title = name.trim();
    if (!title) return;
    setBusy(true);
    try {
      if (onDevice) {
        const { createBoard } = await import('@/lib/local/store');
        const board = await createBoard(title, folder?.id);
        onOpenChange(false);
        setName('');
        window.location.assign(`/local/board?id=${board.id}`);
        return;
      }
      const board = await api.createBoard(title, folder);
      boardsChanged();
      onOpenChange(false);
      setName('');
      router.push(`/b/${board.id}`);
    } catch (err) {
      toast.error(
        !onDevice && err instanceof TypeError
          ? folder
            ? 'Reconnect to add a board to this collection.'
            : 'Couldn’t connect. Choose “On this device” to work offline.'
          : err instanceof Error
            ? err.message
            : 'Could not create the board.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
        <form onSubmit={create} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>New board</DialogTitle>
            <DialogDescription>Give your board a name. You can change it later.</DialogDescription>
          </DialogHeader>
          <LimitedInput
            limit={LIMITS.boardTitle}
            placeholder="e.g. Design sketches"
            className="h-12 rounded-xl px-3 text-base"
            aria-label="Board name"
            value={name}
            onValueChange={setName}
            autoFocus
          />
          {folder ? (
            <p className="rounded-xl bg-secondary p-3 text-sm [overflow-wrap:anywhere]">
              <strong>{folder.title}</strong>
              <br />
              {!onDevice && !online
                ? 'Reconnect to add a board to this collection.'
                : accessHint(folder)}
            </p>
          ) : signedIn && online ? (
            <fieldset className="grid sm:grid-cols-2 gap-2">
              <legend className="sr-only">Keep it</legend>
              {(
                [
                  [
                    'cloud',
                    Cloud,
                    'In your account',
                    FEATURES.audioCalls && FEATURES.recordings
                      ? 'Share it, call, record'
                      : 'Invite others to draw',
                  ],
                  ['device', HardDrive, 'On this device', 'Private, works offline'],
                ] as const
              ).map(([value, Icon, label, hint]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={place === value}
                  onClick={() => setPlace(value)}
                  className={cn(
                    'flex items-start gap-2 rounded-lg border p-2.5 text-left transition-colors',
                    place === value ? 'border-brand bg-brand/10' : 'hover:bg-accent',
                  )}
                >
                  <Icon
                    className={cn(
                      'mt-0.5 size-4 shrink-0',
                      value === 'cloud' ? 'fill-current text-cloud' : 'text-device',
                    )}
                    aria-hidden
                  />
                  <span className="min-w-0">
                    <span className="block font-medium text-sm">{label}</span>
                    <span className="block text-muted-foreground text-xs">{hint}</span>
                  </span>
                </button>
              ))}
            </fieldset>
          ) : (
            <p className="flex items-center gap-2 text-muted-foreground text-xs">
              <HardDrive className="size-4 shrink-0 text-device" aria-hidden />
              {signedIn
                ? 'You’re offline. This board will be saved on this device. You can move it to your account later.'
                : 'Saved in this browser. Sign in to share it.'}
            </p>
          )}
          {!signedIn && (
            <p className="text-xs text-muted-foreground">
              <a
                href="/privacy#younger-learners"
                target="_blank"
                rel="noreferrer"
                className="underline"
              >
                For families
              </a>{' '}
              ·{' '}
              <a href="/terms" target="_blank" rel="noreferrer" className="underline">
                Terms
              </a>{' '}
              ·{' '}
              <a href="/privacy" target="_blank" rel="noreferrer" className="underline">
                Privacy
              </a>
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              className="h-11"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              className="h-11 rounded-xl"
              disabled={busy || !name.trim() || (!!folder && !onDevice && !online)}
            >
              {busy && <Spinner />} Create board
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
