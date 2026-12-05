import { DOC } from '@mentroo/shared/constants';
import type * as Y from 'yjs';

/** Long enough that anyone's undo, or someone coming back online, still finds the shape. */
const KEEP_DELETED_MS = 24 * 60 * 60 * 1000;

/**
 * Excalidraw keeps deleted shapes (marked, with all their points) so deletions sync and undo
 * works. Left alone, a board only ever grows. Drops the ones deleted over a day ago.
 */
export function pruneDeleted(doc: Y.Doc, now = Date.now()) {
  const elements = doc.getMap<{ isDeleted?: boolean; updated?: number }>(DOC.elements);
  const old = [...elements.entries()].filter(
    ([, el]) => el?.isDeleted && now - (el.updated ?? now) > KEEP_DELETED_MS,
  );
  if (!old.length) return 0;
  doc.transact(() => {
    for (const [id] of old) elements.delete(id);
  });
  return old.length;
}
