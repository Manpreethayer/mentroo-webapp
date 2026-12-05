'use client';

import { HocuspocusProvider } from '@hocuspocus/provider';
import { notebookName } from '@mentroo/shared';
import { useEffect, useState } from 'react';
import * as Y from 'yjs';
import { env } from '@/lib/env';
import { keepLocally } from '@/lib/local-boards';
import { accessToken } from '@/lib/supabase';

/**
 * Your own notebook on this board: marks only you see, how far you've read, your flashcards.
 * A Yjs doc like the board's, kept in this browser too (works offline, opens at once) and synced
 * to your other devices. Nobody else can open it, so it's yours even on a view-only board.
 */
export function useNotebook(boardId: string, userId: string) {
  const [doc, setDoc] = useState<Y.Doc | null>(null);
  useEffect(() => {
    const d = new Y.Doc();
    const local = keepLocally(userId, `${boardId}.notebook`, d);
    const provider = new HocuspocusProvider({
      url: env.collabUrl,
      name: notebookName(boardId, userId),
      document: d,
      token: async () => (await accessToken()) ?? '',
    });
    setDoc(d);
    return () => {
      provider.destroy();
      void local.destroy();
      d.destroy();
      setDoc(null);
    };
  }, [boardId, userId]);
  return doc;
}
