import { exportToBlob, getSceneVersion } from '@excalidraw/excalidraw';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { api } from './api';
import { PAPER } from './canvas-background';

/** Wait for drawing to pause this long before taking a picture. */
const SETTLE_MS = 4000;
/** And at most this often. */
const EVERY_MS = 20_000;

/**
 * Keep the board's card picture up to date: a small image of the drawing, taken a few seconds
 * after you stop drawing (at most every 20 s) and when you leave the tab. Only what changed is
 * sent; an empty board keeps none. Light, on paper, whatever the theme (cards show it as is).
 */
export function keepPreview(
  excalidraw: ExcalidrawImperativeAPI,
  boardId: string,
  /** Where the picture goes: the board's card in the cloud, or this device for local boards. */
  save: (image: Blob | null) => Promise<unknown> = (image) => api.boardPreview(boardId, image),
) {
  // What this browser last sent for this board: opening an unchanged board sends nothing.
  const KEY = `mentroo:preview:${boardId}`;
  let sent = -1;
  try {
    sent = Number(localStorage.getItem(KEY) ?? -1);
  } catch {}
  let hadContent = excalidraw.getSceneElements().length > 0;
  let takeAgain = false;
  let lastAt = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let busy = false;

  const take = async () => {
    timer = null;
    const elements = excalidraw.getSceneElements();
    const version = getSceneVersion(elements);
    if (busy) {
      takeAgain = true;
      return;
    }
    // Never clear a card while its drawing is still loading.
    if (version === sent || (!elements.length && !hadContent)) return;
    busy = true;
    try {
      const blob = elements.length
        ? await exportToBlob({
            elements,
            files: excalidraw.getFiles(),
            appState: {
              ...excalidraw.getAppState(),
              exportBackground: true,
              exportWithDarkMode: false,
              viewBackgroundColor: PAPER,
            },
            maxWidthOrHeight: 640,
            mimeType: 'image/webp',
            quality: 0.75,
            exportPadding: 24,
          })
        : null;
      await save(blob);
      sent = version;
      lastAt = Date.now();
      try {
        localStorage.setItem(KEY, String(version));
      } catch {}
    } catch {
      // A missing preview only means a plainer card; try again on the next change.
    } finally {
      busy = false;
      if (takeAgain) {
        takeAgain = false;
        void take();
      }
    }
  };

  const schedule = () => {
    if (timer) clearTimeout(timer);
    const wait = Math.max(SETTLE_MS, lastAt + EVERY_MS - Date.now());
    timer = setTimeout(() => void take(), wait);
  };

  let seen = -1;
  const off = excalidraw.onChange((elements) => {
    const v = getSceneVersion(elements);
    if (v === seen) return; // pointer moves, selection: not a drawing change
    seen = v;
    if (excalidraw.getSceneElements().length) {
      hadContent = true;
      if (v !== sent) schedule();
    } else if (hadContent) {
      if (timer) clearTimeout(timer);
      void take();
    }
  });
  const onHide = () => {
    if (document.visibilityState === 'hidden' && timer) void take();
  };
  document.addEventListener('visibilitychange', onHide);
  return () => {
    off();
    document.removeEventListener('visibilitychange', onHide);
    if (timer) {
      clearTimeout(timer);
      void take();
    }
  };
}
