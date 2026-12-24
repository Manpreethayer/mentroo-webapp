'use client';

import type { Session } from '@mentroo/shared';
import { FEATURES } from '@mentroo/shared/constants';
import { Mic, PlayCircle } from 'lucide-react';
import Link from 'next/link';
import { useCallback } from 'react';
import { LoadMore } from '@/components/load-more';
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
import { usePages } from '@/lib/use-pages';
import { cn } from '@/lib/utils';

const length = (ms: number | null) => {
  if (ms === null) return 'In progress';
  const m = Math.round(ms / 60_000);
  return m < 1 ? 'Under a minute' : `${m} min`;
};

export function SessionsPanel({
  boardId,
  isGuestOwner,
  canRecord,
  onClose,
}: {
  boardId: string;
  isGuestOwner: boolean;
  canRecord: boolean;
  onClose: () => void;
}) {
  const fetchPage = useCallback((cursor?: string) => api.sessions(boardId, cursor), [boardId]);
  const list = usePages<Session>(fetchPage);
  const sessions = list.items;
  const error = list.error;

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="left" className="w-full bg-card sm:max-w-sm">
        <SheetHeader>
          <SheetTitle>Recordings</SheetTitle>
          <SheetDescription>
            Watch the board being drawn{FEATURES.audioCalls && ', with the sound of the call'}.
          </SheetDescription>
        </SheetHeader>
        <div className="flex-1 space-y-3 overflow-y-auto px-4 pb-4">
          {isGuestOwner && (
            <Alert>
              <AlertDescription>
                <span>
                  <Link
                    href={`/login?next=${encodeURIComponent(`/b/${boardId}`)}`}
                    className="font-medium text-brand underline underline-offset-4"
                  >
                    Sign in
                  </Link>{' '}
                  to watch your recordings.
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
              Nothing recorded yet. {canRecord ? 'Press' : 'The host can press'}{' '}
              <b className="text-foreground">Record</b> at the top of the board to keep the drawing
              {FEATURES.audioCalls && ' and the call’s sound'}.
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
                  <PlayCircle className="size-7 shrink-0 text-brand" />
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
          <LoadMore
            hasMore={list.hasMore}
            loading={list.loadingMore}
            onLoad={() => void list.loadMore()}
            label="Older recordings"
          />
        </div>
      </SheetContent>
    </Sheet>
  );
}
