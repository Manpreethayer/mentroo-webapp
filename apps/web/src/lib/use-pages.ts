'use client';

import type { Page } from '@mentroo/shared';
import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

export interface Pages<T> {
  /** null until the first page arrives. */
  items: T[] | null;
  setItems: Dispatch<SetStateAction<T[] | null>>;
  hasMore: boolean;
  loadingMore: boolean;
  error: string | null;
  loadMore: () => Promise<void>;
  reload: () => Promise<void>;
}

/**
 * A list fetched a page at a time with the API's cursors. `fetchPage` should be stable
 * (useCallback); a new one starts over from the first page.
 */
export function usePages<T>(fetchPage: ((cursor?: string) => Promise<Page<T>>) | null): Pages<T> {
  const [items, setItems] = useState<T[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Ignore answers to a fetch that was superseded (the list was reloaded meanwhile).
  const generation = useRef(0);

  const reload = useCallback(async () => {
    if (!fetchPage) return;
    const gen = ++generation.current;
    setError(null);
    try {
      const page = await fetchPage();
      if (gen !== generation.current) return;
      setItems(page.items);
      setCursor(page.nextCursor);
    } catch (err) {
      if (gen === generation.current)
        setError(err instanceof Error ? err.message : 'Could not load this list.');
    }
  }, [fetchPage]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const loadMore = useCallback(async () => {
    if (!fetchPage || !cursor || loadingMore) return;
    const gen = generation.current;
    setLoadingMore(true);
    try {
      const page = await fetchPage(cursor);
      if (gen !== generation.current) return;
      setItems((list) => [...(list ?? []), ...page.items]);
      setCursor(page.nextCursor);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load more.');
    } finally {
      setLoadingMore(false);
    }
  }, [fetchPage, cursor, loadingMore]);

  return { items, setItems, hasMore: cursor !== null, loadingMore, error, loadMore, reload };
}
