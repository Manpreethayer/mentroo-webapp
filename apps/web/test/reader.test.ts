import { DOC, type DocumentMeta, type ReaderMark, type ReaderPosition } from '@mentroo/shared';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { readingAt, sameReading } from '../src/components/reader/reading';

const mark = (doc: string, page: number, at: number): ReaderMark => ({
  doc,
  page,
  kind: 'pen',
  color: '#000',
  points: [0, 0, 10, 10],
  by: 'u',
  at,
});

describe('recordings of reading', () => {
  it('show the host’s page with only that page’s marks, in the order they were made', () => {
    const doc = new Y.Doc();
    doc.getMap<DocumentMeta>(DOC.documents).set('book', {
      name: 'Physics',
      pages: 300,
      bytes: 1,
      addedBy: 'u',
      created: 1,
    });
    expect(readingAt(doc)).toBeNull();

    const marks = doc.getMap<ReaderMark>(DOC.marks);
    marks.set('b', mark('book', 12, 2));
    marks.set('a', mark('book', 12, 1));
    marks.set('other-page', mark('book', 13, 3));
    marks.set('other-book', mark('notes', 12, 4));
    const reading = doc.getMap<ReaderPosition>(DOC.reading);
    reading.set('host', { doc: 'book', page: 12, open: true });

    const at = readingAt(doc);
    expect(at).toMatchObject({ doc: 'book', page: 12, name: 'Physics', full: false });
    expect(at?.marks.map(([id]) => id)).toEqual(['a', 'b']);
    // Nothing on screen changed: the replay doesn't redraw.
    expect(sameReading(at, readingAt(doc))).toBe(true);

    marks.set('c', mark('book', 12, 5));
    expect(sameReading(at, readingAt(doc))).toBe(false);

    reading.set('host', { doc: 'book', page: 12, open: false });
    expect(readingAt(doc)).toBeNull();
  });
});
