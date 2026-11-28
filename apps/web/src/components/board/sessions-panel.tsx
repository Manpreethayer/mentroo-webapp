'use client';

import type { Session } from '@mentroo/shared';
import { Mic, PlayCircle } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

const length = (ms: number | null) => {
  if (ms === null) return 'In progress';
  const m = Math.round(ms / 60_000);
  return m < 1 ? 'Under a minute' : `${m} min`;
};

export function SessionsPanel({
  boardId,
  isGuestOwner,
  onClose,
}: {
  boardId: string;
  isGuestOwner: boolean;
  onClose: () => void;
}) {
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.sessions(boardId).then(setSessions, (e: Error) => setError(e.message));
  }, [boardId]);

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="left" className="w-full sm:max-w-sm">
        <SheetHeader>
          <SheetTitle>Sessions</SheetTitle>
          <SheetDescription>Replay any session: the board and the audio together.</SheetDescription>
        </SheetHeader>
        <div className="flex-1 space-y-3 overflow-y-auto px-4 pb-4">
          {isGuestOwner && (
            <Alert>
              <AlertDescription>
                <span>
                  <Link
                    href={`/login?next=${encodeURIComponent(`/b/${boardId}`)}`}
                    className="font-medium text-primary underline underline-offset-4"
                  >
                    Sign in
                  </Link>{' '}
                  to watch your replays.
                </span>
              </AlertDescription>
            </Alert>
          )}
          {error && <p className="text-destructive text-sm">{error}</p>}
          {!sessions && !error && (
            <div className="space-y-2">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-16 rounded-xl" />
              ))}
            </div>
          )}
          {sessions?.length === 0 && (
            <p className="text-muted-foreground text-sm">
              No sessions yet. Press <b className="text-foreground">Start session</b> and everything
              on the board, plus the call’s audio, is recorded for replay.
            </p>
          )}
          <ul className="space-y-1">
            {sessions?.map((l) => (
              <li key={l.id}>
                <Link
                  href={l.endedAt ? `/b/${boardId}/replay/${l.id}` : '#'}
                  aria-disabled={!l.endedAt}
                  className={cn(
                    'flex items-center gap-3 rounded-xl p-3 transition-colors',
                    l.endedAt ? 'hover:bg-accent' : 'pointer-events-none opacity-60',
                  )}
                >
                  <PlayCircle className="size-7 shrink-0 text-primary" />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      {new Date(l.startedAt).toLocaleDateString(undefined, {
                        weekday: 'short',
                        day: 'numeric',
                        month: 'short',
                      })}
                      {' · '}
                      {new Date(l.startedAt).toLocaleTimeString(undefined, {
                        hour: 'numeric',
                        minute: '2-digit',
                      })}
                    </p>
                    <p className="text-muted-foreground text-sm">{length(l.durationMs)}</p>
                  </div>
                  {l.hasAudio && (
                    <Badge variant="secondary">
                      <Mic /> Audio
                    </Badge>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </SheetContent>
    </Sheet>
  );
}
