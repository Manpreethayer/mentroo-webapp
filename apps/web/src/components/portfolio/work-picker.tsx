'use client';
import type { PageWork, WorkCard } from '@mentroo/shared';
import { LIMITS, PAGE_LIMITS } from '@mentroo/shared/constants';
import { FolderOpen, PenLine, Plus, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { LimitedInput } from '@/components/ui/limited-input';
import { api } from '@/lib/api';
import { usePages } from '@/lib/use-pages';
import { OrderedList } from './ordered-list';

export function WorkPicker({
  selected,
  change,
}: {
  selected: WorkCard[];
  change: (items: WorkCard[]) => void;
}) {
  const [query, setQuery] = useState('');
  const [term, setTerm] = useState('');
  const [folders, setFolders] = useState<WorkCard[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setTerm(query.trim()), 250);
    return () => clearTimeout(timer);
  }, [query]);
  useEffect(() => {
    void api.collections().then(
      (rows) =>
        setFolders(
          rows
            .filter((c) => c.owner && c.boardCount)
            .map((c) => ({
              id: c.id,
              kind: 'collections',
              title: c.title,
              previewUrl: c.previewUrl ?? null,
              count: c.boardCount,
              allowCloning: c.allowCloning,
            })),
        ),
      () => setFailed(true),
    );
  }, []);
  const list = usePages(
    useCallback(
      (cursor?: string) => api.boards({ scope: 'owned', cursor, q: term || undefined }),
      [term],
    ),
  );
  const choices: WorkCard[] = [
    ...folders.filter((f) => f.title.toLowerCase().includes(term.toLowerCase())),
    ...(list.items ?? []).map((b) => ({
      id: b.id,
      kind: 'boards' as const,
      title: b.title,
      count: 1,
      previewUrl: b.previewUrl,
      allowCloning: !!b.allowCloning,
    })),
  ];
  const remove = (w: PageWork) => change(selected.filter((s) => s.id !== w.id));
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <h2 className="font-medium">
        Featured work · {selected.length}/{PAGE_LIMITS.work}
      </h2>
      <p className="text-muted-foreground text-sm">
        Visitors can view these drawings and future edits without signing in. Collections include
        the boards they contain when you publish. Existing cloning settings apply.
      </p>
      {selected.length >= PAGE_LIMITS.work && (
        <p role="status" className="text-sm text-muted-foreground">
          Remove a featured item to add another.
        </p>
      )}
      <OrderedList items={selected} identify={(w) => w.id} label={(w) => w.title} onChange={change}>
        {(w) => (
          <>
            <span className="min-w-0 flex-1 truncate">{w.title}</span>
            <Button
              size="icon"
              variant="ghost"
              className="size-11"
              aria-label={`Remove ${w.title}`}
              onClick={() => remove(w)}
            >
              <X />
            </Button>
          </>
        )}
      </OrderedList>
      <LimitedInput
        limit={LIMITS.search}
        value={query}
        aria-label="Search your work"
        onValueChange={setQuery}
        placeholder="Find a board or collection"
        className="h-11"
      />
      {(failed || list.error) && (
        <p role="alert">Couldn’t load your work. Check your connection.</p>
      )}
      {list.items && !choices.length && (
        <p className="text-muted-foreground text-sm">
          {term ? 'No matches.' : 'Your account boards and nonempty collections will appear here.'}
        </p>
      )}
      <div className="flex max-h-80 flex-col gap-1 overflow-auto">
        {choices
          .filter((w) => !selected.some((s) => s.id === w.id))
          .map((w) => (
            <button
              key={w.id}
              type="button"
              disabled={selected.length >= PAGE_LIMITS.work}
              onClick={() => change([...selected, w])}
              className="flex items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-muted disabled:opacity-50"
            >
              {w.kind === 'boards' ? <PenLine size={18} /> : <FolderOpen size={18} />}
              <span className="min-w-0 flex-1">
                <strong className="block truncate font-medium">{w.title}</strong>
                <span className="text-muted-foreground text-xs">
                  {w.kind === 'boards' ? 'Board' : `Collection · ${w.count} boards`}
                  {w.allowCloning ? ' · Cloning on' : ''}
                </span>
              </span>
              <Plus size={17} />
            </button>
          ))}
        {list.hasMore && (
          <Button variant="outline" onClick={list.loadMore} disabled={list.loadingMore}>
            More boards
          </Button>
        )}
      </div>
    </div>
  );
}
