/**
 * Mentroo on this device: boards and books kept in this browser, with no account and no server.
 * Private, and they work offline. Board drawings and book notebooks are Yjs docs saved with
 * y-indexeddb (see `localDocName`), the same shape as in the cloud, so turning on sync later
 * needs no conversion. This database holds the lists, the book files and the board images.
 *
 * Names start `mentroo-local`, not `mentroo:` (signing out clears those): this belongs to the
 * device, not to an account.
 */

const DB = 'mentroo-local';
const VERSION = 1;

export interface LocalBoard {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  /** A small picture of the drawing, for its card. */
  preview?: Blob;
}

export interface LocalBook {
  id: string;
  name: string;
  pages: number;
  bytes: number;
  createdAt: number;
  openedAt: number;
  cover?: Blob;
}

interface StoredFile {
  key: string;
  blob: Blob;
}

/** The Yjs doc name for a board's drawing or a book's notebook on this device. */
export const localDocName = (kind: 'board' | 'notebook', id: string) =>
  `mentroo-local:${kind}:${id}`;

let opening: Promise<IDBDatabase> | null = null;
function db() {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => {
      const d = req.result;
      d.createObjectStore('boards', { keyPath: 'id' });
      d.createObjectStore('books', { keyPath: 'id' });
      // Board images (`<boardId>/<fileId>`) and book PDFs (`book/<bookId>`).
      d.createObjectStore('files', { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      opening = null;
      reject(req.error);
    };
  });
  return opening;
}

const done = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

async function run<T>(
  store: string,
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T>,
) {
  const tx = (await db()).transaction(store, mode);
  return done(fn(tx.objectStore(store)));
}

/* ---------------------------------------------------------------- changes */

const CHANGED = 'mentroo-local:changed';
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(CHANGED);

/** Tell lists here and in other tabs to refresh. */
function changed() {
  window.dispatchEvent(new Event(CHANGED));
  channel?.postMessage(1);
}

export function onLocalChange(fn: () => void) {
  window.addEventListener(CHANGED, fn);
  channel?.addEventListener('message', fn);
  return () => {
    window.removeEventListener(CHANGED, fn);
    channel?.removeEventListener('message', fn);
  };
}

/**
 * Ask the browser to keep this storage (not clear it when space runs low, and on Safari not
 * after a week away). Browsers grant it to installed apps and sites people use; asking is free.
 */
export async function keepStorage() {
  try {
    if (navigator.storage?.persisted && !(await navigator.storage.persisted()))
      await navigator.storage.persist();
  } catch {
    // Not supported: the data is still saved, just not guaranteed.
  }
}

/** How much this device's storage Mentroo uses, and how much the browser allows. */
export async function storageUse() {
  try {
    const e = await navigator.storage?.estimate?.();
    return e ? { used: e.usage ?? 0, quota: e.quota ?? 0 } : null;
  } catch {
    return null;
  }
}

/* ---------------------------------------------------------------- boards */

export async function listBoards() {
  const all = await run<LocalBoard[]>('boards', 'readonly', (s) => s.getAll());
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}

export const getBoard = (id: string) =>
  run<LocalBoard | undefined>('boards', 'readonly', (s) => s.get(id));

export async function createBoard(title = 'Untitled board') {
  const now = Date.now();
  const board: LocalBoard = { id: crypto.randomUUID(), title, createdAt: now, updatedAt: now };
  await run('boards', 'readwrite', (s) => s.put(board));
  void keepStorage();
  changed();
  return board;
}

/** Put a board as it is (restoring from a backup). */
export async function saveBoard(board: LocalBoard) {
  await run('boards', 'readwrite', (s) => s.put(board));
  changed();
}

export async function updateBoard(id: string, patch: Partial<Omit<LocalBoard, 'id'>>) {
  const board = await getBoard(id);
  if (!board) return;
  await run('boards', 'readwrite', (s) => s.put({ ...board, updatedAt: Date.now(), ...patch }));
  changed();
}

export async function deleteBoard(id: string) {
  await run('boards', 'readwrite', (s) => s.delete(id));
  const files = await run<IDBValidKey[]>('files', 'readonly', (s) =>
    s.getAllKeys(IDBKeyRange.bound(`${id}/`, `${id}/￿`)),
  );
  for (const key of files) await run('files', 'readwrite', (s) => s.delete(key));
  await deleteDatabase(localDocName('board', id));
  changed();
}

/** Images on a board, kept here instead of uploaded (BoardSync's FileStore). */
export function boardFiles(boardId: string) {
  return {
    async upload(fileId: string, blob: Blob) {
      await run('files', 'readwrite', (s) =>
        s.put({ key: `${boardId}/${fileId}`, blob } satisfies StoredFile),
      );
    },
    async download(fileId: string) {
      const f = await run<StoredFile | undefined>('files', 'readonly', (s) =>
        s.get(`${boardId}/${fileId}`),
      );
      if (!f) throw new Error('missing image');
      return f.blob;
    },
  };
}

/* ---------------------------------------------------------------- books */

export async function listBooks() {
  const all = await run<LocalBook[]>('books', 'readonly', (s) => s.getAll());
  return all.sort((a, b) => b.openedAt - a.openedAt);
}

export const getBook = (id: string) =>
  run<LocalBook | undefined>('books', 'readonly', (s) => s.get(id));

export async function getBookFile(id: string) {
  const f = await run<StoredFile | undefined>('files', 'readonly', (s) => s.get(`book/${id}`));
  return f?.blob ?? null;
}

export async function addBook(file: File, info: { pages: number; cover: Blob | null }) {
  const now = Date.now();
  const book: LocalBook = {
    id: crypto.randomUUID(),
    name: file.name.replace(/\.pdf$/i, '').slice(0, 120) || 'Untitled',
    pages: info.pages,
    bytes: file.size,
    createdAt: now,
    openedAt: now,
    ...(info.cover && { cover: info.cover }),
  };
  // The file first: a book listed without its file would be broken.
  await run('files', 'readwrite', (s) =>
    s.put({ key: `book/${book.id}`, blob: file } satisfies StoredFile),
  );
  await run('books', 'readwrite', (s) => s.put(book));
  void keepStorage();
  changed();
  return book;
}

/** Put a book and its file as they are (restoring from a backup). */
export async function saveBook(book: LocalBook, file: Blob) {
  await run('files', 'readwrite', (s) =>
    s.put({ key: `book/${book.id}`, blob: file } satisfies StoredFile),
  );
  await run('books', 'readwrite', (s) => s.put(book));
  changed();
}

export async function updateBook(id: string, patch: Partial<Omit<LocalBook, 'id'>>) {
  const book = await getBook(id);
  if (!book) return;
  await run('books', 'readwrite', (s) => s.put({ ...book, ...patch }));
  changed();
}

export async function deleteBook(id: string) {
  await run('books', 'readwrite', (s) => s.delete(id));
  await run('files', 'readwrite', (s) => s.delete(`book/${id}`));
  await deleteDatabase(localDocName('notebook', id));
  changed();
}

/* ---------------------------------------------------------------- moved to an account */

const MOVED = 'mentroo-local:moved';

/**
 * Where boards and books moved to when they went into an account, so an old link or an open
 * tab finds them (`/local/board?id=…` leads to the account's board).
 */
export function rememberMove(kind: 'board' | 'book', localId: string, accountId: string) {
  try {
    const all = JSON.parse(localStorage.getItem(MOVED) ?? '{}') as Record<string, string>;
    all[`${kind}:${localId}`] = accountId;
    localStorage.setItem(MOVED, JSON.stringify(all));
  } catch {
    // Storage unavailable: old links just say it's not here.
  }
}

export function movedTo(kind: 'board' | 'book', localId: string) {
  try {
    const all = JSON.parse(localStorage.getItem(MOVED) ?? '{}') as Record<string, string>;
    return all[`${kind}:${localId}`] ?? null;
  } catch {
    return null;
  }
}

function deleteDatabase(name: string) {
  return new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
}
