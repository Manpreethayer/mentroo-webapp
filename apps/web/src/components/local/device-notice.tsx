'use client';

import { FEATURES } from '@mentroo/shared/constants';
import { CloudUpload } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useAccount } from '@/components/app/app-shell';
import { boardsChanged } from '@/components/app/board-events';
import { Button } from '@/components/ui/button';
import { moveAll } from '@/lib/local/move';
import {
  type LocalBoard,
  type LocalBook,
  listBoards,
  listBooks,
  onLocalChange,
} from '@/lib/local/store';

/** What "Not now" hid: the banner comes back when something new is kept on this device. */
const DISMISSED = 'mentroo-local:notice-dismissed';
const dismissedIds = () => {
  try {
    return new Set(JSON.parse(localStorage.getItem(DISMISSED) ?? '[]') as string[]);
  } catch {
    return new Set<string>();
  }
};

const count = (n: number, what: string) => (n ? `${n} ${what}${n === 1 ? '' : 's'}` : '');

/**
 * Signed in, with boards or PDFs still only in this browser (made before signing in): move
 * them all into the account, here. Nothing when there are none.
 */
export function DeviceNotice() {
  const me = useAccount();
  const [items, setItems] = useState<{ boards: LocalBoard[]; books: LocalBook[] } | null>(null);
  const [moving, setMoving] = useState<{ fraction: number; current: string } | null>(null);
  const [dismissed, setDismissed] = useState<Set<string> | null>(null);
  useEffect(() => setDismissed(dismissedIds()), []);
  useEffect(() => {
    const load = () =>
      void Promise.all([listBoards(), FEATURES.books ? listBooks() : []]).then(
        ([boards, books]) => setItems({ boards, books }),
        () => setItems(null),
      );
    load();
    return onLocalChange(load);
  }, []);
  // Leaving mid-move would stop it (what moved stays moved; the rest stays here).
  useEffect(() => {
    if (!moving) return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', stay);
    return () => window.removeEventListener('beforeunload', stay);
  }, [moving]);

  if (!me || !items || !dismissed) return null;
  const total = items.boards.length + items.books.length;
  if (!total && !moving) return null;
  const ids = [...items.boards, ...items.books].map((x) => x.id);
  if (!moving && ids.every((id) => dismissed.has(id))) return null;
  const notNow = () => {
    try {
      localStorage.setItem(DISMISSED, JSON.stringify(ids));
    } catch {}
    setDismissed(new Set(ids));
  };
  const what = [count(items.boards.length, 'board'), count(items.books.length, 'PDF')]
    .filter(Boolean)
    .join(' and ');

  const moveEverything = async () => {
    if (moving) return;
    setMoving({ fraction: 0, current: '' });
    const r = await moveAll(items, me.id, (fraction, current) => setMoving({ fraction, current }));
    setMoving(null);
    boardsChanged();
    const moved = [count(r.moved.boards, 'board'), count(r.moved.books, 'PDF')]
      .filter(Boolean)
      .join(' and ');
    if (!r.failed.length) toast.success(`Moved ${moved} to your account`);
    else
      toast.error(
        `${r.failed.length === 1 ? `“${r.failed[0]?.name}” couldn’t` : `${r.failed.length} couldn’t`} move, so ${r.failed.length === 1 ? 'it’s' : 'they’re'} still on this device${moved ? ` (moved ${moved})` : ''}`,
        { description: r.failed[0]?.reason, duration: 12_000 },
      );
  };

  return (
    <div className="mb-6 flex flex-col gap-3 rounded-xl border border-brand/40 bg-brand/5 p-4 sm:flex-row sm:items-center">
      <CloudUpload className="size-6 shrink-0 text-brand" aria-hidden />
      <div className="min-w-0 flex-1">
        {moving ? (
          <>
            <p className="truncate font-medium text-sm">
              Moving{moving.current ? ` “${moving.current}”` : ''}…{' '}
              {Math.round(moving.fraction * 100)}%
            </p>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-brand transition-[width]"
                style={{ width: `${Math.max(2, moving.fraction * 100)}%` }}
              />
            </div>
            <p className="mt-1.5 text-muted-foreground text-xs">
              Keep this page open. Anything not moved yet stays on this device.
            </p>
          </>
        ) : (
          <>
            <p className="font-medium text-sm">
              {what} {total === 1 ? 'is' : 'are'} only on this device
            </p>
            <p className="text-muted-foreground text-sm">
              Move {total === 1 ? 'it' : 'them'} into your account to use{' '}
              {total === 1 ? 'it' : 'them'} everywhere and share {total === 1 ? 'it' : 'them'}.
            </p>
          </>
        )}
      </div>
      {!moving && (
        <div className="flex shrink-0 gap-2">
          <Button variant="ghost" onClick={notNow}>
            Not now
          </Button>
          <Button onClick={moveEverything}>Move {total === 1 ? 'it' : `all ${total}`}</Button>
        </div>
      )}
    </div>
  );
}
