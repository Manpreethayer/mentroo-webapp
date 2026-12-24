import type { BookProgress } from '@mentroo/shared';
import { FEATURES, type Flashcard, NOTEBOOK, type ReadingProgress } from '@mentroo/shared';
import { countPages } from '@mentroo/shared/page-ranges';
import * as Y from 'yjs';

/**
 * How far someone is in a book, read from their notebook (the Yjs doc the collab server saves):
 * pages read, the last page, and their flashcards (how many, how many due). For the library
 * list, which shouldn't have to open every notebook in the browser.
 */
export function summarize(state: Uint8Array, bookId: string, now: number): BookProgress {
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, state);
    const p = FEATURES.studyProgress
      ? doc.getMap<ReadingProgress>(NOTEBOOK.progress).get(bookId)
      : null;
    let cards = 0;
    let due = 0;
    if (FEATURES.flashcards)
      for (const c of doc.getMap<Flashcard>(NOTEBOOK.cards).values()) {
        if (c.doc !== bookId) continue;
        cards++;
        if (c.due <= now) due++;
      }
    return { read: p ? countPages(p.read) : 0, last: p?.last ?? 0, cards, due };
  } finally {
    doc.destroy();
  }
}
