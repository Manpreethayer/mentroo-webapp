import { fitsText, LIMITS, truncateText } from '@mentroo/shared/constants';

/**
 * Mentroo on this device: boards and books kept in this browser, with no account and no server.
 * Private, and they work offline. Board drawings and book notebooks are Yjs docs saved with
 * y-indexeddb (see `localDocName`), the same shape as in the cloud, so turning on sync later
 * needs no conversion. This database holds the lists, the book files and the board images.
 *
 * Names start `mentroo-local`, not `mentroo:` (signing out clears those): this belongs to the
 * device, not to an account.
 */

function boardTitle(value: string) {
  const title = value.trim();
  if (!title || !fitsText(title, LIMITS.boardTitle))
    throw new Error(`Use a name of 1–${LIMITS.boardTitle} characters.`);
  return title;
}

const DB = 'mentroo-local';
const VERSION = 2;

export interface LocalCollection {
  id: string;
  title: string;
  // A partial move can be retried without splitting the remaining boards into another folder.
  destination?: { userId: string; id: string };
}

export interface LocalBoard {
  collectionId?: string | null;
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  openedAt?: number;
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
      d.createObjectStore('collections', { keyPath: 'id' });
      if (d.objectStoreNames.contains('boards')) return;
      d.createObjectStore('boards', { keyPath: 'id' });
      d.createObjectStore('books', { keyPath: 'id' });
      // Board images (`<boardId>/<fileId>`) and book PDFs (`book/<bookId>`).
      d.createObjectStore('files', { keyPath: 'key' });
    };
    req.onblocked = () => {
      opening = null;
      reject(new Error('Close older Mentroo tabs and reload to update storage.'));
    };
    req.onsuccess = () => {
      req.result.onversionchange = () => {
        req.result.close();
        opening = null;
      };
      resolve(req.result);
    };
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
  const request = fn(tx.objectStore(store));
  if (mode === 'readonly') return done(request);
  // Request success can precede a transaction abort, e.g. on a full device.
  return new Promise<T>((resolve, reject) => {
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error);
  });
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

export const listCollections = () =>
  run<LocalCollection[]>('collections', 'readonly', (s) => s.getAll());
export const getCollection = (id: string) =>
  run<LocalCollection | undefined>('collections', 'readonly', (s) => s.get(id));
export async function saveCollection(c: LocalCollection) {
  c = { ...c, title: boardTitle(c.title) };
  await run('collections', 'readwrite', (s) => s.put(c));
  changed();
  return c;
}
export async function createCollection(title: string) {
  void keepStorage();
  return saveCollection({ id: crypto.randomUUID(), title });
}

async function editLibrary(fn: (boards: IDBObjectStore, folders: IDBObjectStore) => Promise<void>) {
  const tx = (await db()).transaction(['boards', 'collections'], 'readwrite');
  const completion = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('Could not save changes.'));
  });
  await Promise.all([completion, fn(tx.objectStore('boards'), tx.objectStore('collections'))]);
  changed();
}

// Some WebKit sessions accept IndexedDB writes but reject Blob values. Keep the
// normal zero-copy path, and retry failed preview transactions with encoded bytes.
type StoredBoard = Omit<LocalBoard, 'preview'> & {
  preview?: Blob | { bytes: ArrayBuffer; type: string };
};

function readBoard({ preview, ...board }: StoredBoard): LocalBoard {
  return {
    ...board,
    preview:
      preview && !(preview instanceof Blob)
        ? new Blob([preview.bytes], { type: preview.type })
        : preview,
  };
}

let usePreviewBytes = false;
async function writePreviews<T extends { preview?: Blob }>(
  items: T[],
  write: (rows: (Omit<T, 'preview'> & Pick<StoredBoard, 'preview'>)[]) => Promise<void>,
) {
  if (!items.some((item) => item.preview)) return write(items);
  if (!usePreviewBytes) {
    try {
      return await write(items);
    } catch (error) {
      if (
        !(error instanceof DOMException) ||
        !['UnknownError', 'DataCloneError'].includes(error.name)
      )
        throw error;
    }
  }
  // Finish conversion before opening the transaction so it stays active.
  const rows = await Promise.all(
    items.map(async ({ preview, ...item }) => ({
      ...item,
      preview: preview && { bytes: await preview.arrayBuffer(), type: preview.type },
    })),
  );
  await write(rows);
  usePreviewBytes = true;
}

// Publish all metadata together only after the drawings and files have been saved.
export function publishCopies(items: LocalBoard[], folder?: LocalCollection) {
  const copies = items.map((item) => ({ ...item, title: boardTitle(item.title) }));
  if (folder) folder = { ...folder, title: boardTitle(folder.title) };
  return writePreviews(copies, (rows) =>
    editLibrary(async (boards, folders) => {
      if (folder) folders.add(folder);
      for (const b of rows) boards.add(b);
    }),
  );
}

export async function deleteCollection(id: string, onlyIfEmpty = false) {
  await editLibrary(async (boards, folders) => {
    const all: StoredBoard[] = await done(boards.getAll());
    for (const b of all) {
      if (b.collectionId !== id) continue;
      if (onlyIfEmpty) return;
      boards.put({ ...b, collectionId: null });
    }
    folders.delete(id);
  });
}

/** Recent sorts by last open and doesn't need to decode or retain any artwork. */
export async function listBoardMetadata() {
  const all = await run<StoredBoard[]>('boards', 'readonly', (s) => s.getAll());
  return all.map(({ preview: _, ...board }) => board);
}

export async function listBoards() {
  const all = await run<StoredBoard[]>('boards', 'readonly', (s) => s.getAll());
  return all.sort((a, b) => b.updatedAt - a.updatedAt).map(readBoard);
}

export async function getBoard(id: string) {
  const board = await run<StoredBoard | undefined>('boards', 'readonly', (s) => s.get(id));
  return board && readBoard(board);
}

/** Opening a device board brings its shortcut back without changing its edit date. */
export function markBoardOpened(id: string) {
  return editLibrary(async (boards) => {
    const board = await done(boards.get(id));
    if (board) boards.put({ ...board, openedAt: Date.now() });
  });
}

export async function createBoard(title = 'Untitled board', collectionId?: string) {
  const now = Date.now();
  const board: LocalBoard = {
    id: crypto.randomUUID(),
    title: boardTitle(title),
    collectionId,
    createdAt: now,
    updatedAt: now,
  };
  await editLibrary(async (boards, folders) => {
    if (collectionId && !(await done(folders.getKey(collectionId))))
      throw new Error('Collection no longer available.');
    boards.put(board);
  });
  void keepStorage();
  return board;
}

/** Put a board as it is (restoring from a backup). */
export async function saveBoard(board: LocalBoard) {
  await writePreviews([board], async ([row]) => {
    await run('boards', 'readwrite', (s) => s.put(row));
  });
  changed();
}

export async function updateBoard(id: string, patch: Partial<Omit<LocalBoard, 'id'>>) {
  if (patch.title !== undefined) patch = { ...patch, title: boardTitle(patch.title) };
  await writePreviews([patch], ([row]) =>
    editLibrary(async (boards, folders) => {
      const board = await done(boards.get(id));
      if (!board) return;
      if (patch.collectionId && !(await done(folders.getKey(patch.collectionId))))
        throw new Error('Collection no longer available.');
      boards.put({ ...board, updatedAt: Date.now(), ...row });
    }),
  );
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
    name: truncateText(file.name.replace(/\.pdf$/i, '').trim(), LIMITS.documentName) || 'Untitled',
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
