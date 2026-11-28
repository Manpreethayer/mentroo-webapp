'use client';

import type { Board } from '@mentroo/shared';
import { Clock, X } from 'lucide-react';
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
import { api } from '@/lib/api';

const loginFor = (boardId: string) => `/login?next=${encodeURIComponent(`/b/${boardId}`)}`;

export function GuestBanner({ expiresAt, boardId }: { expiresAt: string | null; boardId: string }) {
  const router = useRouter();
  const days = expiresAt
    ? Math.max(1, Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 86_400_000))
    : 7;
  return (
    <div className="flex items-center justify-center gap-3 border-b bg-warning px-4 py-1.5 text-sm text-warning-foreground">
      <Clock className="size-4 shrink-0" />
      <span>
        This board is deleted in {days} {days === 1 ? 'day' : 'days'}. Sign in free to keep it and
        watch replays.
      </span>
      <Button size="sm" onClick={() => router.push(loginFor(boardId))}>
        Keep it
      </Button>
    </div>
  );
}

/** A quick board owned by a signed-in host: give it a name. */
export function ClaimBanner({
  boardId,
  onClaimed,
}: {
  boardId: string;
  onClaimed: (b: Board) => void;
}) {
  const [name, setName] = useState('');
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;
  return (
    <form
      className="flex flex-wrap items-center justify-center gap-2 border-b bg-secondary px-4 py-1.5 text-secondary-foreground text-sm"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          onClaimed(await api.saveBoard(boardId, name.trim()));
          toast.success('Saved to your boards.');
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Could not save.');
        }
      }}
    >
      <span>Name this board</span>
      <Input
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Person, group or project"
        aria-label="Board name"
        maxLength={60}
        className="h-7 w-44 bg-background"
      />
      <Button type="submit" size="sm" disabled={!name.trim()}>
        Save to my boards
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label="Dismiss"
        onClick={() => setHidden(true)}
      >
        <X />
      </Button>
    </form>
  );
}

/** After a guest ends their first session: the moment we ask them to keep it. */
export function SavePrompt({ boardId, onClose }: { boardId: string; onClose: () => void }) {
  const router = useRouter();
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Your session is saved, for now</DialogTitle>
          <DialogDescription>
            Sign in free to keep this board, watch the replay with audio, and reuse the same link
            next time. Otherwise the board is deleted in 7 days.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Not now
          </Button>
          <Button onClick={() => router.push(loginFor(boardId))}>Keep my board</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
