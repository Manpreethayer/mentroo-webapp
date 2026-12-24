'use client';

import { useEffect, useState } from 'react';

/** Object URLs for pictures kept as Blobs (board previews, book covers), freed when they change. */
export function useBlobUrls<T extends { id: string }>(items: T[] | null, field: keyof T) {
  const [urls, setUrls] = useState(() => new Map<string, string>());
  // A discarded render never gets a cleanup, so only allocate URLs after commit.
  useEffect(() => {
    const next = new Map<string, string>();
    for (const it of items ?? []) {
      const b = it[field];
      if (b instanceof Blob) next.set(it.id, URL.createObjectURL(b));
    }
    setUrls((previous) => (previous.size || next.size ? next : previous));
    return () => {
      for (const url of next.values()) URL.revokeObjectURL(url);
    };
  }, [items, field]);
  return urls;
}
