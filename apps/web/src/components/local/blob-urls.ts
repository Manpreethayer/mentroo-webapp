'use client';

import { useEffect, useMemo } from 'react';

/** Object URLs for pictures kept as Blobs (board previews, book covers), freed when they change. */
export function useBlobUrls<T extends { id: string }>(items: T[] | null, field: keyof T) {
  const urls = useMemo(() => {
    const m = new Map<string, string>();
    for (const it of items ?? []) {
      const b = it[field];
      if (b instanceof Blob) m.set(it.id, URL.createObjectURL(b));
    }
    return m;
  }, [items, field]);
  useEffect(
    () => () => {
      for (const u of urls.values()) URL.revokeObjectURL(u);
    },
    [urls],
  );
  return urls;
}
