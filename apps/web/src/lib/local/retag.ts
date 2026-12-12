import { NOTEBOOK } from '@mentroo/shared/constants';
import * as Y from 'yjs';

/** Who made things on this device (the reader there runs as this user). */
export const DEVICE_USER = 'local';

/**
 * A notebook's entries name their book (marks, flashcards and bookmarks by `doc`, progress by
 * key) and who made them (`by`). In the account the book has a new id and they're the
 * account's: point them at both.
 */
export function retagNotebook(update: Uint8Array, from: string, to: string, userId: string) {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, update);
  doc.transact(() => {
    for (const name of [NOTEBOOK.marks, NOTEBOOK.cards, NOTEBOOK.bookmarks]) {
      const map = doc.getMap<{ doc?: string; by?: string }>(name);
      for (const [id, v] of map) {
        if (!v || (v.doc !== from && v.by !== DEVICE_USER)) continue;
        map.set(id, {
          ...v,
          ...(v.doc === from && { doc: to }),
          ...(v.by === DEVICE_USER && { by: userId }),
        });
      }
    }
    const progress = doc.getMap(NOTEBOOK.progress);
    const mine = progress.get(from);
    if (mine !== undefined) {
      progress.set(to, mine);
      progress.delete(from);
    }
  });
  const state = Y.encodeStateAsUpdate(doc);
  doc.destroy();
  return state;
}
