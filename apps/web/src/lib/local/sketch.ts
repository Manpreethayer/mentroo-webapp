import { restoreElements } from '@excalidraw/excalidraw';
import type { ExcalidrawFreeDrawElement } from '@excalidraw/excalidraw/element/types';
import { DOC } from '@mentroo/shared/constants';
import { IndexeddbPersistence, storeState } from 'y-indexeddb';
import * as Y from 'yjs';
import type { SketchStroke } from './start';
import { localDocName, saveBoard } from './store';

/** Loaded only on "Keep drawing". Store ordinary editable strokes before opening the board. */
export async function createSketchBoard(strokes: SketchStroke[]) {
  const id = crypto.randomUUID();
  const now = Date.now();
  const board = { id, title: 'Untitled board', createdAt: now, updatedAt: now };
  const elements = restoreElements(
    strokes.map(({ ink, marker, points }) => {
      const [x, y] = points[0];
      let left = x,
        right = x,
        top = y,
        bottom = y;
      const relative = points.map(([px, py]) => {
        left = Math.min(left, px);
        right = Math.max(right, px);
        top = Math.min(top, py);
        bottom = Math.max(bottom, py);
        return [px - x, py - y] as ExcalidrawFreeDrawElement['points'][number];
      });
      // Excalidraw represents a tap as a short two-point stroke.
      if (relative.length === 1)
        relative.push([0.01, 0.01] as ExcalidrawFreeDrawElement['points'][number]);
      const stroke: Partial<ExcalidrawFreeDrawElement> = {
        type: 'freedraw',
        x,
        y,
        width: Math.max(0.01, right - left),
        height: Math.max(0.01, bottom - top),
        points: relative,
        simulatePressure: true,
        pressures: [],
        strokeColor: ink,
        strokeWidth: marker ? 4 : 1,
        opacity: marker ? 35 : 100,
      };
      // restoreElements fills in IDs, fractional indices and the remaining style defaults.
      return stroke as ExcalidrawFreeDrawElement;
    }),
    null,
  );
  const doc = new Y.Doc();
  const local = new IndexeddbPersistence(localDocName('board', id), doc);
  try {
    await local.whenSynced;
    const map = doc.getMap(DOC.elements);
    doc.transact(() => {
      for (const el of elements) map.set(el.id, el);
    });
    await storeState(local, true);
    await saveBoard(board);
  } finally {
    await local.destroy();
    doc.destroy();
  }
  return board;
}
