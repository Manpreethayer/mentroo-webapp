import type { LibraryPersistenceAdapter } from '@excalidraw/excalidraw/data/library';

/**
 * Excalidraw's shape library, kept in this browser (it's yours, not the board's, like on
 * excalidraw.com). Libraries installed from libraries.excalidraw.com land here too.
 */
const KEY = 'mentroo:library';

export const libraryAdapter: LibraryPersistenceAdapter = {
  load() {
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? { libraryItems: JSON.parse(raw) } : null;
    } catch {
      return null;
    }
  },
  save({ libraryItems }) {
    localStorage.setItem(KEY, JSON.stringify(libraryItems));
  },
};

/**
 * "Browse libraries" tells libraries.excalidraw.com which tab to send the chosen library back
 * to, by this tab's window name; with none, the site opens a new tab instead. Give the tab a
 * name of its own (kept for the tab's lifetime), so the library comes back here.
 */
export function nameThisTab() {
  if (!window.name.startsWith('mentroo-')) window.name = `mentroo-${crypto.randomUUID()}`;
}
