import type { HocuspocusProvider } from '@hocuspocus/provider';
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

// A small index for the dashboard. Only the board name (account and board IDs)
// is kept here. The actual pending files live in the board's IndexedDB.
const PENDING = 'pending-images:';
const DRAWINGS = 'pending-drawing:';

export function clearPendingDrawing(name: string) {
  try {
    localStorage.removeItem(DRAWINGS + name);
  } catch {}
}

/** Index outstanding strokes separately from the image queue. Don't count the initial
 * handshake or incoming updates as edits. Wait for both the local copy and server ack
 * before clearing the warning, including when this board is reopened in a new tab. */
export function trackDrawing(local: IndexeddbPersistence, provider: HocuspocusProvider) {
  const key = DRAWINGS + local.name;
  let marked = false;
  try {
    marked = !!localStorage.getItem(key);
  } catch {}
  let dirty = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const remember = () => {
    if (marked || !dirty) return;
    try {
      localStorage.setItem(key, '1');
      marked = true;
    } catch {}
  };
  const onUpdate = (_bytes: Uint8Array, origin: unknown) => {
    if (origin === provider || origin === local) return;
    dirty = true;
    // Avoid synchronous storage writes on the drawing path for ordinary fast acks.
    if (!provider.isSynced || !navigator.onLine) remember();
    else if (!marked && !timer)
      timer = setTimeout(() => {
        timer = undefined;
        remember();
      }, 800);
  };
  const acknowledged = () => {
    if (!local.synced || !provider.isSynced || provider.hasUnsyncedChanges) return;
    dirty = false;
    if (marked) {
      clearPendingDrawing(local.name);
      marked = false;
    }
  };
  local.doc.on('update', onUpdate);
  local.on('synced', acknowledged);
  provider.on('unsyncedChanges', acknowledged);
  provider.on('synced', acknowledged);
  provider.on('disconnect', remember);
  window.addEventListener('pagehide', remember);
  window.addEventListener('offline', remember);
  return () => {
    remember();
    clearTimeout(timer);
    window.removeEventListener('pagehide', remember);
    window.removeEventListener('offline', remember);
    provider.off('disconnect', remember);
    provider.off('synced', acknowledged);
    provider.off('unsyncedChanges', acknowledged);
    local.off('synced', acknowledged);
    local.doc.off('update', onUpdate);
  };
}

export function markPending(name: string, pending: boolean) {
  try {
    if (pending) localStorage.setItem(PENDING + name, '1');
    else localStorage.removeItem(PENDING + name);
  } catch {}
}

export function pendingBoard(userId: string) {
  try {
    for (const kind of [PENDING, DRAWINGS]) {
      const prefix = `${kind}${PREFIX}${userId}:`;
      const id = Object.keys(localStorage)
        .find((key) => key.startsWith(prefix))
        ?.slice(prefix.length);
      if (id) return id;
    }
  } catch {
    return undefined;
  }
}

/** Forget every board kept in this browser (signing out on a shared computer). */
export async function clearLocalBoards() {
  try {
    for (const key of Object.keys(localStorage))
      if (key.startsWith(PENDING) || key.startsWith(DRAWINGS)) localStorage.removeItem(key);
  } catch {}
  if (!('indexedDB' in window) || !('databases' in indexedDB)) return;
  const dbs = await indexedDB.databases().catch(() => []);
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
