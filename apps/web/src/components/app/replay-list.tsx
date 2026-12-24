'use client';

import type { SessionListItem } from '@mentroo/shared';
import { FEATURES } from '@mentroo/shared/constants';
import { Mic, PlayCircle } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect } from 'react';
import { toast } from 'sonner';
import { LoadMore } from '@/components/load-more';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { usePages } from '@/lib/use-pages';
import { useAccount } from './app-shell';
import { when } from './board-list';
import { SignInPrompt } from './sign-in-prompt';

const duration = (ms: number | null) => {
  if (ms === null) return '—';
  const min = Math.round(ms / 60_000);
  if (min < 1) return 'Under a minute';
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${min % 60} min`;
};

/** Every recorded session on your boards and the ones shared with you, newest first. */
export function ReplayList() {
  const me = useAccount();
  const fetchPage = useCallback((cursor?: string) => api.replays(cursor), []);
  const list = usePages<SessionListItem>(me ? fetchPage : null);
  useEffect(() => {
    if (list.error && navigator.onLine) toast.error(list.error);
  }, [list.error]);
  const items = list.error ? [] : list.items;

  if (!me)
    return (
      <SignInPrompt
        title="Recordings"
        icon={<PlayCircle />}
        message={
          FEATURES.audioCalls
            ? 'Record a board with its call to watch it later, here. Recording needs an account: sign in, then press Record on a board.'
            : 'Sign in to find your board recordings here.'
        }
      />
    );

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-8 sm:py-10">
      <div className="mb-6">
        <h1 className="font-heading font-medium text-3xl tracking-tight">Recordings</h1>
        <p className="mt-1 text-muted-foreground">From your boards and the ones shared with you.</p>
      </div>
      {items === null ? (
        <div className="grid gap-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-14 rounded-lg" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center rounded-xl border border-dashed px-6 py-14 text-center">
          <h2 className="font-medium">Nothing recorded yet</h2>
          <p className="mt-1 max-w-md text-muted-foreground text-sm">
            Press Record on a board to keep the drawing
            {FEATURES.audioCalls && ', and the call’s sound while the host is on the call'}. It
            shows up here when you stop.
          </p>
        </div>
      ) : (
        <ul className="overflow-hidden rounded-xl border bg-card">
          {items.map((s) => {
            const start = new Date(s.startedAt);
            return (
              <li
                key={s.id}
                className="relative flex items-center gap-3 border-b px-4 py-3 last:border-b-0 hover:bg-accent/40"
              >
                <PlayCircle className="size-7 shrink-0 text-brand" />
                <div className="min-w-0 flex-1">
                  <Link
                    href={`/b/${s.boardId}/replay/${s.id}`}
                    className="block truncate font-medium after:absolute after:inset-0"
                  >
                    {s.boardTitle}
                  </Link>
                  <span className="block truncate text-muted-foreground text-xs">
                    {when(s.startedAt)},{' '}
                    {start.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
                  </span>
                </div>
                {s.hasAudio && (
                  <Mic className="size-4 shrink-0 text-muted-foreground" aria-label="With audio" />
                )}
                <span className="w-28 shrink-0 whitespace-nowrap text-right text-muted-foreground text-sm">
                  {duration(s.durationMs)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <LoadMore
        hasMore={list.hasMore}
        loading={list.loadingMore}
        onLoad={() => void list.loadMore()}
        label="Show more recordings"
      />
    </div>
  );
}
