'use client';

import { FolderOpen } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { collectionPath } from '@/lib/collections';
import { getCollection, listBoards, onLocalChange } from '@/lib/local/store';
import { usePages } from '@/lib/use-pages';
import { useBoardsChanged } from './board-events';

/** Mounted only while the canvas sidebar is open. */
export function CollectionSwitcher({
  id,
  current,
  device = false,
  title,
}: {
  id: string;
  current: string;
  device?: boolean;
  title?: string;
}) {
  const [localName, setLocalName] = useState<string>();
  const name = device ? localName : title;
  const [local, setLocal] = useState<{ id: string; title: string }[]>([]);
  const fetchPage = useCallback((cursor?: string) => api.boards({ collection: id, cursor }), [id]);
  const list = usePages(device ? null : fetchPage);
  const { reload } = list;
  useBoardsChanged(
    useCallback(() => {
      if (!device) void reload();
    }, [device, reload]),
  );
  useEffect(() => {
    if (!device) return;
    const refresh = () => {
      void getCollection(id).then((c) => setLocalName(c?.title));
      void listBoards().then((boards) => setLocal(boards.filter((b) => b.collectionId === id)));
    };
    refresh();
    return onLocalChange(refresh);
  }, [device, id]);
  return (
    <section aria-label="Collection boards" className="mb-2 border-b pb-2">
      <a
        className="flex h-11 items-center gap-2 rounded-xl px-3 font-medium text-brand text-sm hover:bg-secondary"
        href={collectionPath(id, device)}
      >
        <FolderOpen className="size-4 shrink-0" />
        <span className="truncate">{name ?? 'Collection'}</span>
      </a>
      <div className="max-h-[32dvh] overflow-y-auto">
        {(device ? local : list.items)?.map((b) => (
          <a
            key={b.id}
            href={device ? `/local/board?id=${b.id}` : `/b/${b.id}`}
            aria-current={current === b.id ? 'page' : undefined}
            className="block truncate rounded-lg py-3 pr-2 pl-9 text-sm hover:bg-muted aria-[current]:bg-secondary"
          >
            {b.title}
          </a>
        ))}
        {list.hasMore && (
          <button
            className="h-11 w-full text-sm"
            type="button"
            disabled={list.loadingMore}
            onClick={list.loadMore}
          >
            Show more
          </button>
        )}
      </div>
    </section>
  );
}
