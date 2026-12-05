'use client';

import { HocuspocusProvider } from '@hocuspocus/provider';
import { notebookName } from '@mentroo/shared';
import { useEffect, useState } from 'react';
import { IndexeddbPersistence } from 'y-indexeddb';
import * as Y from 'yjs';
import { env } from '@/lib/env';
import { localDocName } from '@/lib/local/store';
import { keepLocally } from '@/lib/local-boards';
import { accessToken } from '@/lib/supabase';

/**
 * Your own notebook on a book: marks only you see, notes, how far you've read, flashcards,
 * bookmarks. The same whether you read alone or on a board. A Yjs doc like a board's, kept in
 * this browser too (works offline, opens at once) and synced to your other devices. Nobody else
 * can open it, so it's yours even on a view-only board.
 */
export function useNotebook(bookId: string, userId: string, onDevice = false) {
  const [doc, setDoc] = useState<Y.Doc | null>(null);
  useEffect(() => {
    const d = new Y.Doc();
    // On this device (no account): kept here only, never synced.
    const local = onDevice
      ? new IndexeddbPersistence(localDocName('notebook', bookId), d)
      : keepLocally(userId, `${bookId}.notebook`, d);
    const provider = onDevice
      ? null
      : new HocuspocusProvider({
          url: env.collabUrl,
          name: notebookName(bookId, userId),
          document: d,
          token: async () => (await accessToken()) ?? '',
        });
    setDoc(d);
    return () => {
      provider?.destroy();
      void local.destroy();
      d.destroy();
      setDoc(null);
    };
  }, [bookId, userId, onDevice]);
  return doc;
}
