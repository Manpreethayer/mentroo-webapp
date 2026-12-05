import { IndexeddbPersistence } from 'y-indexeddb';
import type * as Y from 'yjs';

const PREFIX = 'mentroo:';

/**
 * A copy of each board in this browser (IndexedDB), per user: the board opens at once from it,
 * and anything drawn while offline is kept, even across a reload, until it reaches the server.
 */
export function keepLocally(userId: string, boardId: string, doc: Y.Doc) {
  return new IndexeddbPersistence(`${PREFIX}${userId}:${boardId}`, doc);
}

/** Forget every board kept in this browser (signing out on a shared computer). */
export async function clearLocalBoards() {
  if (!('databases' in indexedDB)) return;
  const dbs = await indexedDB.databases();
  await Promise.all(
    dbs
      .filter((d) => d.name?.startsWith(PREFIX))
      .map(
        (d) =>
          new Promise<void>((resolve) => {
            const req = indexedDB.deleteDatabase(d.name as string);
            req.onsuccess = req.onerror = req.onblocked = () => resolve();
          }),
      ),
  );
}
