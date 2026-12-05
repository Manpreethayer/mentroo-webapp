import { CaptureUpdateAction } from '@excalidraw/excalidraw';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';

/*
 * The canvas in our colours. Excalidraw draws the dark theme by inverting a light canvas
 * (invert(93%) hue-rotate(180deg)), so dark mode needs the light colour that comes out closest
 * to our ink-navy background: #f9fdff renders as #101416 (the filter can't go darker than
 * that, so true navy is out of reach). Light mode gets our paper tone.
 */
export const PAPER = '#fcfbf8';
const FOR_DARK = '#f9fdff';
/** Only replace Excalidraw's default or our own; never a background someone picked. */
const OURS = new Set(['#ffffff', '#fff', PAPER, FOR_DARK]);

export function applyCanvasBackground(api: ExcalidrawImperativeAPI, dark: boolean) {
  const current = api.getAppState().viewBackgroundColor.toLowerCase();
  const want = dark ? FOR_DARK : PAPER;
  if (current === want || !OURS.has(current)) return;
  api.updateScene({
    appState: { viewBackgroundColor: want },
    captureUpdate: CaptureUpdateAction.NEVER,
  });
}

/** Resolves once Excalidraw has loaded its initial scene (it replaces the canvas when it does). */
export function excalidrawReady(api: ExcalidrawImperativeAPI, signal?: AbortSignal) {
  return new Promise<void>((resolve) => {
    const check = () => {
      if (signal?.aborted) return;
      if (api.getAppState().isLoading) setTimeout(check, 20);
      else resolve();
    };
    check();
  });
}
