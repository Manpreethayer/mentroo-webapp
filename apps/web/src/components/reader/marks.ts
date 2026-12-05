'use client';

import { DOC, NOTEBOOK, type ReaderMark } from '@mentroo/shared';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import * as Y from 'yjs';
import { useYMap } from './use-ymap';

/** Changes made here, so Ctrl/⌘+Z undoes your own marks and not other people's. */
const MINE = Symbol('reader');

export type Visibility = 'everyone' | 'me';
export type NewMark = Pick<ReaderMark, 'kind' | 'color' | 'width' | 'rects' | 'points' | 'text'>;

const EMPTY = new Y.Doc();

/**
 * Marks on a PDF from two places: the board's (everyone sees them) and your notebook's (only
 * you do). Shown together; your undo history covers both, in the order you made them.
 */
export function useMarks({
  doc,
  notebook,
  documentId,
  meId,
  meName,
  canDraw,
}: {
  doc: Y.Doc;
  notebook: Y.Doc | null;
  documentId: string;
  meId: string;
  meName: string;
  canDraw: boolean;
}) {
  const shared = useMemo(() => doc.getMap<ReaderMark>(DOC.marks), [doc]);
  const own = useMemo(() => (notebook ?? EMPTY).getMap<ReaderMark>(NOTEBOOK.marks), [notebook]);
  const sharedEntries = useYMap<ReaderMark>(doc, DOC.marks);
  const ownEntries = useYMap<ReaderMark>(notebook, NOTEBOOK.marks);

  const { byPage, privateIds, all } = useMemo(() => {
    const byPage = new Map<number, [string, ReaderMark][]>();
    const privateIds = new Set<string>();
    const all: [string, ReaderMark][] = [];
    for (const [list, mine] of [
      [sharedEntries, false],
      [ownEntries, true],
    ] as const)
      for (const e of list) {
        if (e[1].doc !== documentId) continue;
        if (mine) privateIds.add(e[0]);
        all.push(e);
        const l = byPage.get(e[1].page);
        if (l) l.push(e);
        else byPage.set(e[1].page, [e]);
      }
    for (const l of byPage.values()) l.sort((a, b) => a[1].at - b[1].at);
    return { byPage, privateIds, all };
  }, [sharedEntries, ownEntries, documentId]);

  // One undo history per map, and the order you used them in.
  const managers = useMemo(
    () => ({
      shared: new Y.UndoManager(shared, { trackedOrigins: new Set([MINE]), captureTimeout: 0 }),
      own: new Y.UndoManager(own, { trackedOrigins: new Set([MINE]), captureTimeout: 0 }),
    }),
    [shared, own],
  );
  useEffect(
    () => () => {
      managers.shared.destroy();
      managers.own.destroy();
    },
    [managers],
  );
  const done = useRef<('shared' | 'own')[][]>([]);
  const undone = useRef<('shared' | 'own')[][]>([]);
  const did = useCallback((which: ('shared' | 'own')[]) => {
    if (!which.length) return;
    done.current.push(which);
    undone.current = [];
  }, []);

  const mapOf = useCallback(
    (id: string) => (own.has(id) ? own : shared.has(id) ? shared : null),
    [own, shared],
  );

  const add = useCallback(
    (page: number, m: NewMark, visibility: Visibility) => {
      const mine = visibility === 'me' || !canDraw;
      if (mine && !notebook) return null;
      const id = crypto.randomUUID();
      const target = mine ? own : shared;
      target.doc?.transact(
        () =>
          target.set(id, { ...m, doc: documentId, page, by: meId, name: meName, at: Date.now() }),
        MINE,
      );
      did([mine ? 'own' : 'shared']);
      return id;
    },
    [canDraw, notebook, own, shared, documentId, meId, meName, did],
  );

  /** Erase: your private marks, and the board's if you can draw on it. */
  const remove = useCallback(
    (ids: string[]) => {
      const touched: ('shared' | 'own')[] = [];
      for (const [map, key] of [
        [own, 'own'],
        [shared, 'shared'],
      ] as const) {
        if (key === 'shared' && !canDraw) continue;
        const here = ids.filter((id) => map.has(id));
        if (!here.length) continue;
        map.doc?.transact(() => {
          for (const id of here) map.delete(id);
        }, MINE);
        touched.push(key);
      }
      did(touched);
    },
    [own, shared, canDraw, did],
  );

  /** Change a mark. `undoable: false` for fixes nobody meant to make (filling in old data). */
  const update = useCallback(
    (id: string, patch: Partial<ReaderMark>, undoable = true) => {
      const map = mapOf(id);
      const m = map?.get(id);
      if (!map || !m || (map === shared && !canDraw)) return;
      map.doc?.transact(() => map.set(id, { ...m, ...patch }), undoable ? MINE : null);
      if (undoable) did([map === own ? 'own' : 'shared']);
    },
    [mapOf, shared, own, canDraw, did],
  );

  const undo = useCallback(() => {
    const which = done.current.pop();
    if (!which) return;
    for (const k of which) managers[k === 'own' ? 'own' : 'shared'].undo();
    undone.current.push(which);
  }, [managers]);
  const redo = useCallback(() => {
    const which = undone.current.pop();
    if (!which) return;
    for (const k of which) managers[k === 'own' ? 'own' : 'shared'].redo();
    done.current.push(which);
  }, [managers]);

  const canEdit = useCallback(
    (id: string) => privateIds.has(id) || (canDraw && shared.has(id)),
    [privateIds, canDraw, shared],
  );

  return { byPage, all, privateIds, add, remove, update, undo, redo, canEdit };
}
