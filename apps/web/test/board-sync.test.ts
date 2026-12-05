import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { BoardSync, dataUrlToBlob, nextSendDelay } from '../src/lib/board-sync';
import { pointerInterval } from '../src/lib/presence';
import { sampleServerTime, serverNow } from '../src/lib/server-clock';

type El = OrderedExcalidrawElement;

// Excalidraw needs a browser. This is its rule for matching up two copies of a board.
vi.mock('@excalidraw/excalidraw', () => ({
  CaptureUpdateAction: { NEVER: 'never' },
  getSceneVersion: (els: El[]) => els.reduce((n, e) => n + e.version, 0),
  reconcileElements: (local: El[], remote: El[]) => {
    const merged = new Map(local.map((e) => [e.id, e]));
    for (const r of remote) {
      const l = merged.get(r.id);
      const keepLocal =
        l &&
        (l.version > r.version || (l.version === r.version && l.versionNonce < r.versionNonce));
      if (!keepLocal) merged.set(r.id, r);
    }
    return [...merged.values()];
  },
}));

/** Someone with the board open: their canvas, their document, and the sync between them. */
function person(clientId: number) {
  const doc = new Y.Doc();
  doc.clientID = clientId;
  let scene: El[] = [];
  const sync = new BoardSync(
    doc,
    {
      getSceneElementsIncludingDeleted: () => scene,
      getAppState: () => ({}),
      getFiles: () => ({}),
      updateScene: ({ elements }: { elements: El[] }) => {
        scene = elements;
      },
    } as unknown as ExcalidrawImperativeAPI,
    { upload: vi.fn(), download: vi.fn() },
  );
  const draw = (id: string, version: number, versionNonce: number, text: string) => {
    const el = { id, version, versionNonce, text, type: 'text' } as unknown as El;
    scene = [...scene.filter((e) => e.id !== id), el];
    sync.onLocalChange(scene, {});
  };
  return { doc, sync, draw, see: () => scene.map((e) => (e as unknown as { text: string }).text) };
}

const exchange = (a: Y.Doc, b: Y.Doc) => {
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
};

describe('two people on a board', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  // Yjs settles a tie by document id and Excalidraw by nonce; the boards must match whether or
  // not those agree.
  it.each([
    [1, 2, 1, 2],
    [1, 2, 2, 1],
    [2, 1, 1, 2],
    [2, 1, 2, 1],
  ])(
    'match after changing a shape at the same moment (ids %i %i, nonces %i %i)',
    (ia, ib, na, nb) => {
      const a = person(ia);
      const b = person(ib);
      a.draw('x', 1, 9, 'start');
      vi.runAllTimers();
      exchange(a.doc, b.doc);
      vi.runAllTimers();
      expect(b.see()).toEqual(['start']);

      a.draw('x', 2, na, 'from a');
      b.draw('x', 2, nb, 'from b');
      for (let i = 0; i < 4; i++) {
        vi.runAllTimers();
        exchange(a.doc, b.doc);
      }
      vi.runAllTimers();
      expect(a.see()).toEqual(b.see());
      expect(a.see()).toEqual([na < nb ? 'from a' : 'from b']);
    },
  );
});

it('sends big changes less often, and ordinary drawing at full speed', () => {
  const stroke = (points: number) => ({ points: Array(points) }) as unknown as El;
  expect(nextSendDelay([stroke(100)])).toBe(50);
  expect(nextSendDelay([stroke(1500)])).toBeGreaterThan(250);
  expect(nextSendDelay(Array(2000).fill(stroke(2)))).toBe(500);
});

it('keeps pointer traffic bounded however many people are there', () => {
  const perSecond = (n: number) => (n * n * 1000) / pointerInterval(n, false);
  expect(pointerInterval(5, false)).toBe(33);
  for (const n of [20, 50, 100]) expect(perSecond(n)).toBeLessThan(13_000);
  expect(pointerInterval(50, true)).toBe(33);
});

// The API takes whole milliseconds; a half would have it refuse a session's audio.
it('tells the server time in whole milliseconds', () => {
  sampleServerTime(String(Date.now() + 5000), 1, 4);
  expect(Number.isInteger(serverNow())).toBe(true);
});

describe('board images', () => {
  it('turn data: URLs into bytes without fetch (the CSP refuses fetching data: URLs)', async () => {
    const png = dataUrlToBlob('data:image/png;base64,iVBORw0KGgo=');
    expect(png.type).toBe('image/png');
    expect([...new Uint8Array(await png.arrayBuffer())]).toEqual([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    const svg = dataUrlToBlob('data:image/svg+xml,%3Csvg%3E%3C%2Fsvg%3E');
    expect(await svg.text()).toBe('<svg></svg>');
  });
});
