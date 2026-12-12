import { NOTEBOOK } from '@mentroo/shared/constants';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { retagNotebook } from '../src/lib/local/retag';

describe('moving a notebook to a new book id', () => {
  it('points marks, cards, bookmarks and progress at the new id', () => {
    const doc = new Y.Doc();
    doc.getMap(NOTEBOOK.marks).set('m1', { doc: 'old', page: 2, text: 'note', by: 'local' });
    doc.getMap(NOTEBOOK.marks).set('m2', { doc: 'other', page: 1 });
    doc.getMap(NOTEBOOK.cards).set('c1', { doc: 'old', page: 3, front: 'Q' });
    doc.getMap(NOTEBOOK.bookmarks).set('b1', { doc: 'old', page: 4 });
    doc.getMap(NOTEBOOK.progress).set('old', { read: '1-3', last: 3, at: 1 });

    const out = new Y.Doc();
    Y.applyUpdate(out, retagNotebook(Y.encodeStateAsUpdate(doc), 'old', 'new', 'user-1'));
    expect(out.getMap(NOTEBOOK.marks).get('m1')).toEqual({
      doc: 'new',
      page: 2,
      text: 'note',
      by: 'user-1',
    });
    expect(out.getMap(NOTEBOOK.marks).get('m2')).toEqual({ doc: 'other', page: 1 });
    expect(out.getMap(NOTEBOOK.cards).get('c1')).toMatchObject({ doc: 'new', front: 'Q' });
    expect(out.getMap(NOTEBOOK.bookmarks).get('b1')).toMatchObject({ doc: 'new' });
    expect(out.getMap(NOTEBOOK.progress).get('new')).toEqual({ read: '1-3', last: 3, at: 1 });
    expect(out.getMap(NOTEBOOK.progress).has('old')).toBe(false);
  });
});
