'use client';

import { FEATURES } from '@mentroo/shared/constants';
import { useState } from 'react';
import { PlaceIcon } from '@/components/storage-badge';
import type { LocalBoard } from '@/lib/local/store';
import { cn } from '@/lib/utils';
import { useAccount } from './app-shell';
import { BoardActionsMenu } from './board-actions-menu';
import { BoardCover, BoardInitial } from './board-cover';
import { boardColumns, when } from './board-list';

const href = (b: LocalBoard) => `/local/board?id=${b.id}`;
const edited = (b: LocalBoard & { collectionTitle?: string }) =>
  b.collectionTitle ?? `Edited ${when(new Date(b.updatedAt).toISOString())}`;

function useDeviceBoardActions(board: LocalBoard) {
  const me = useAccount();
  const [moving, setMoving] = useState(false);
  return {
    controls: (
      <BoardActionsMenu board={board} mode="device" accountId={me?.id} onMoving={setMoving} />
    ),
    moving,
  };
}

export function DeviceBoardTile({
  board,
  previewUrl,
}: {
  board: LocalBoard;
  previewUrl: string | undefined;
}) {
  const actions = useDeviceBoardActions(board);
  return (
    <li className="group relative min-w-0 rounded-2xl border bg-card p-2 shadow-[0_2px_0_var(--border)] transition-shadow hover:shadow-md">
      <a
        href={href(board)}
        aria-label={`Open ${board.title}`}
        className="block rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <BoardCover title={board.title} previewUrl={previewUrl} />
      </a>
      <div className="mt-2 flex items-center gap-1 px-1 pb-1">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <a
              href={href(board)}
              className="min-w-0 flex-1 truncate font-medium text-sm"
              title={board.title}
            >
              {board.title}
            </a>
            <PlaceIcon place="device" />
          </div>
          <span className="block truncate text-muted-foreground text-xs">
            {actions.moving ? 'Moving to your account…' : edited(board)}
          </span>
        </div>
        <div className="absolute top-3 right-3 rounded-xl border bg-card shadow-xs">
          {actions.controls}
        </div>
      </div>
    </li>
  );
}

export function DeviceBoardRow({ board }: { board: LocalBoard }) {
  const actions = useDeviceBoardActions(board);
  return (
    <li
      className={cn(
        'group relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 border-b px-4 py-3 last:border-b-0 hover:bg-accent/40',
        boardColumns,
      )}
    >
      <div className="flex min-w-0 items-center gap-3">
        <BoardInitial title={board.title} />
        <div className="min-w-0">
          <span className="flex items-center gap-1.5">
            <a
              href={href(board)}
              className="block truncate font-medium after:absolute after:inset-0"
            >
              {board.title}
            </a>
            <PlaceIcon place="device" />
          </span>
          <span className="block truncate text-muted-foreground text-xs">
            {actions.moving ? 'Moving to your account…' : edited(board)}
          </span>
        </div>
      </div>
      <span className="hidden text-muted-foreground text-sm lg:block">—</span>
      {FEATURES.recordings && (
        <span className="hidden text-muted-foreground text-sm lg:block">—</span>
      )}
      <span className="hidden text-muted-foreground text-sm lg:block">
        {FEATURES.recordings ? '—' : when(new Date(board.createdAt).toISOString())}
      </span>
      <div className="relative z-10 flex items-center justify-end gap-1">{actions.controls}</div>
    </li>
  );
}
