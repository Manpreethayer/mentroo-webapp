'use client';

import { Cloud, HardDrive } from 'lucide-react';
import { useRouter } from 'next/navigation';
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
import { Spinner } from '@/components/ui/spinner';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { boardsChanged } from './sidebar';

/**
 * Name a board and go straight to it, the way "New chat" opens the chat. Signed in, it goes in
 * your account unless you keep it on this device; signed out, it's on this device.
 */
export function NewBoardDialog({
  open,
  onOpenChange,
  signedIn,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  signedIn: boolean;
}) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [place, setPlace] = useState<'cloud' | 'device'>('cloud');
  const onDevice = !signedIn || place === 'device';

  async function create(e: React.FormEvent) {
    e.preventDefault();
    const title = name.trim();
    if (!title) return;
    setBusy(true);
    try {
      if (onDevice) {
        const { createBoard } = await import('@/lib/local/store');
        const board = await createBoard(title);
        onOpenChange(false);
        setName('');
        window.location.assign(`/local/board?id=${board.id}`);
        return;
      }
      const board = await api.createBoard(title);
      boardsChanged();
      onOpenChange(false);
      setName('');
      router.push(`/b/${board.id}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not create the board.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={create} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>New board</DialogTitle>
            <DialogDescription>
              One board for each person, group or project. Come back to it any time.
            </DialogDescription>
          </DialogHeader>
          <Input
            placeholder="Priya, or Design team"
            aria-label="Board name"
            value={name}
            maxLength={60}
            onChange={(e) => setName(e.target.value)}
            autoFocus
          />
          {signedIn ? (
            <fieldset className="grid grid-cols-2 gap-2">
              <legend className="sr-only">Keep it</legend>
              {(
                [
                  ['cloud', Cloud, 'In your account', 'Share it, call, record'],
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
                  <Icon className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
                  <span className="min-w-0">
                    <span className="block font-medium text-sm">{label}</span>
                    <span className="block text-muted-foreground text-xs">{hint}</span>
                  </span>
                </button>
              ))}
            </fieldset>
          ) : (
            <p className="flex items-center gap-2 text-muted-foreground text-xs">
              <HardDrive className="size-3.5 shrink-0" aria-hidden /> Kept on this device, private
              and offline. Sign in to share it.
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !name.trim()}>
              {busy && <Spinner />} Create board
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
