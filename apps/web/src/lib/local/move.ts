import { HocuspocusProvider } from '@hocuspocus/provider';
import { DOC, notebookName } from '@mentroo/shared';
import { IndexeddbPersistence } from 'y-indexeddb';
import * as Y from 'yjs';
import { ApiError, api } from '../api';
import { env } from '../env';
import { keepLocally } from '../local-boards';
import { put } from '../pdf';
import { accessToken } from '../supabase';
import { retagNotebook } from './retag';
import {
  boardFiles,
  deleteBoard,
  deleteBook,
  deleteCollection,
  getBoard,
  getBookFile,
  getCollection,
  type LocalBoard,
  type LocalBook,
  localDocName,
  rememberMove,
  saveCollection,
} from './store';

/**
 * Signing in turns on sync: boards and books made on this device move into the account, where
 * they reach every device and can be shared. Each one is copied through the usual paths (the
 * API, storage, the collab server) and removed from this device only once the account has all
 * of it, so a move that stops halfway loses nothing: what didn't finish is still here.
 */

export class MoveError extends Error {}

/** A Yjs doc on this device, as one update. */
export async function readLocalDoc(name: string) {
  const doc = new Y.Doc();
  const p = new IndexeddbPersistence(name, doc);
  await p.whenSynced;
  const state = Y.encodeStateAsUpdate(doc);
  await p.destroy();
  doc.destroy();
  return state;
}

const within = <T>(ms: number, what: string, promise: Promise<T>) =>
  new Promise<T>((resolve, reject) => {
    const t = setTimeout(
      () => reject(new MoveError(`The server didn’t answer in time (${what}).`)),
      ms,
    );
    promise.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (err) => {
        clearTimeout(t);
        reject(err);
      },
    );
  });

/**
 * Send a doc to the collab server and wait until the server has every change. Also kept in
 * this browser's copy for the account (`keepLocally`), so it opens at once, offline too.
 */
async function pushDoc(name: string, update: Uint8Array, userId: string, keepAs: string) {
  const doc = new Y.Doc();
  const kept = keepLocally(userId, keepAs, doc);
  await kept.whenSynced;
  const provider = new HocuspocusProvider({
    url: env.collabUrl,
    name,
    document: doc,
    token: async () => (await accessToken(userId)) ?? '',
  });
  try {
    await within(
      30_000,
      'connecting',
      new Promise<void>((resolve, reject) => {
        if (provider.isSynced) resolve();
        provider.on('synced', () => resolve());
        provider.on('authenticationFailed', () =>
          reject(new MoveError('The server refused the copy. Sign in again and retry.')),
        );
      }),
    );
    Y.applyUpdate(doc, update);
    await within(
      120_000,
      'saving',
      new Promise<void>((resolve) => {
        if (!provider.hasUnsyncedChanges) resolve();
        provider.on('unsyncedChanges', () => {
          if (!provider.hasUnsyncedChanges) resolve();
        });
      }),
    );
  } finally {
    provider.destroy();
    await kept.destroy();
    doc.destroy();
  }
}

/** Retry when the API says to slow down (moving many things at once). */
async function patient<T>(fn: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (!(err instanceof ApiError) || err.status !== 429 || attempt >= 4) throw err;
      await new Promise((r) => setTimeout(r, 15_000 * (attempt + 1)));
    }
  }
}

// Check the actual drawing. A failed image write can leave a shape without file metadata.
function boardImageIds(state: Uint8Array) {
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, state);
    const ids = new Set<string>();
    const files = doc.getMap(DOC.files);
    const elements = doc.getMap<{ type: string; isDeleted?: boolean; fileId?: string }>(
      DOC.elements,
    );
    for (const el of elements.values()) {
      if (el.type !== 'image' || el.isDeleted) continue;
      if (!el.fileId || !files.has(el.fileId))
        throw new MoveError('An image hasn’t finished saving. Check the board and try again.');
      ids.add(el.fileId);
    }
    return ids;
  } finally {
    doc.destroy();
  }
}

export async function moveDestination(id: string, userId: string) {
  const c = await getCollection(id);
  if (!c) throw new MoveError('This collection changed. Reload and try again.');
  if (c.destination?.userId === userId) {
    try {
      const target = await api.collection(c.destination.id);
      if (target.owner && !target.hasInvites && target.sharing === 'private') return target;
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 404)) throw err;
    }
  }
  // A previous destination might now be shared. Never publish device drawings implicitly.
  const created = await patient(() => api.createCollection(c.title));
  await saveCollection({ ...c, destination: { userId, id: created.id } });
  return created;
}

/** Move a board into the account. Returns the account's board id. */
export async function moveBoard(board: LocalBoard, userId: string) {
  const state = await readLocalDoc(localDocName('board', board.id));
  const ids = boardImageIds(state);
  const target = board.collectionId ? await moveDestination(board.collectionId, userId) : undefined;
  const created = await patient(() =>
    target ? api.createBoard(board.title, target) : api.createBoard(board.title),
  ).catch((err) => {
    if (err instanceof TypeError)
      throw new MoveError('Reconnect to move this board to your account.');
    throw err;
  });
  try {
    const files = boardFiles(board.id);
    for (const fileId of ids) {
      const blob = await files.download(fileId).catch(() => null);
      if (!blob?.size)
        throw new MoveError(
          'An image is missing on this device. Restore it or remove it from the board before moving.',
        );
      await patient(() => api.uploadFile(created.id, fileId, blob));
    }
    await pushDoc(created.id, state, userId, created.id);
    if (board.preview) await api.boardPreview(created.id, board.preview).catch(() => {});
    // A second tab can still be drawing during a slow transfer.
    const current = await getBoard(board.id);
    const latest = await readLocalDoc(localDocName('board', board.id));
    if (
      current?.title !== board.title ||
      current.collectionId !== board.collectionId ||
      latest.length !== state.length ||
      !state.every((v, i) => v === latest[i])
    )
      throw new MoveError('This board changed during the move. Finish editing and try again.');
  } catch (err) {
    // Don't leave a half-copied board in the account (this device still has it).
    await api
      .archiveBoard(created.id)
      .then(() => api.eraseBoard(created.id))
      .catch(() => {});
    if (err instanceof TypeError || (err instanceof DOMException && err.name === 'TimeoutError'))
      throw new MoveError('Couldn’t finish the transfer. Check your connection and try again.');
    throw err;
  }
  rememberMove('board', board.id, created.id);
  await deleteBoard(board.id);
  if (board.collectionId) await deleteCollection(board.collectionId, true);
  return created.id;
}

/** Move a book (its PDF, cover and your notebook on it) into the account. */
export async function moveBook(
  book: LocalBook,
  userId: string,
  onProgress?: (fraction: number) => void,
) {
  const file = await getBookFile(book.id);
  if (!file) throw new MoveError(`“${book.name}” is missing its file on this device.`);
  const notebook = await readLocalDoc(localDocName('notebook', book.id));
  const {
    book: created,
    uploadUrl,
    uploadHeaders,
  } = await patient(() =>
    api.books.create({ name: book.name, bytes: file.size, pages: book.pages }),
  );
  try {
    await put(uploadUrl, uploadHeaders, file, (f) => onProgress?.(f));
    // Storage can take a moment to show a file it just took: ask again before giving up.
    for (let attempt = 0; ; attempt++) {
      try {
        await api.books.ready(created.id);
        break;
      } catch (err) {
        const retry = err instanceof ApiError && (err.status >= 500 || err.code === 'not_uploaded');
        if (!retry || attempt >= 2) throw err;
        await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
      }
    }
    await pushDoc(
      notebookName(created.id, userId),
      retagNotebook(notebook, book.id, created.id, userId),
      userId,
      `${created.id}.notebook`,
    );
  } catch (err) {
    await api.books.remove(created.id).catch(() => {});
    throw err;
  }
  if (book.cover)
    await patient(() => api.books.setCover(created.id, book.cover as Blob)).catch(() => {});
  rememberMove('book', book.id, created.id);
  await deleteBook(book.id);
  return created.id;
}

export interface MoveResult {
  moved: { boards: number; books: number };
  failed: { name: string; reason: string }[];
}

/**
 * Move everything given into the account, one at a time. `onProgress` gets the fraction done
 * (by bytes: books are most of it) and what's moving now.
 */
export async function moveAll(
  items: { boards: LocalBoard[]; books: LocalBook[] },
  userId: string,
  onProgress?: (fraction: number, current: string) => void,
): Promise<MoveResult> {
  const result: MoveResult = { moved: { boards: 0, books: 0 }, failed: [] };
  // A board counts as a small book's worth, so the bar moves for boards too.
  const BOARD = 256 * 1024;
  const total = items.boards.length * BOARD + items.books.reduce((n, b) => n + b.bytes, 0) || 1;
  let done = 0;
  const reason = (err: unknown) =>
    err instanceof ApiError || err instanceof MoveError || err instanceof Error
      ? err.message
      : 'Something went wrong.';

  for (const b of items.boards) {
    onProgress?.(done / total, b.title);
    try {
      await moveBoard(b, userId);
      result.moved.boards++;
    } catch (err) {
      result.failed.push({ name: b.title, reason: reason(err) });
    }
    done += BOARD;
  }
  for (const b of items.books) {
    onProgress?.(done / total, b.name);
    try {
      await moveBook(b, userId, (f) => onProgress?.((done + f * b.bytes) / total, b.name));
      result.moved.books++;
    } catch (err) {
      result.failed.push({ name: b.name, reason: reason(err) });
      // A full library won't take the rest either.
      if (err instanceof ApiError && (err.code === 'library_full' || err.code === 'too_many')) {
        for (const rest of items.books.slice(items.books.indexOf(b) + 1))
          result.failed.push({ name: rest.name, reason: err.message });
        break;
      }
    }
    done += b.bytes;
  }
  onProgress?.(1, '');
  return result;
}
