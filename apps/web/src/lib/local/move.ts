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
  getBookFile,
  type LocalBoard,
  type LocalBook,
  localDocName,
  rememberMove,
} from './store';

/**
 * Signing in turns on sync: boards and books made on this device move into the account, where
 * they reach every device and can be shared. Each one is copied through the usual paths (the
 * API, storage, the collab server) and removed from this device only once the account has all
 * of it, so a move that stops halfway loses nothing: what didn't finish is still here.
 */

export class MoveError extends Error {}

/** A Yjs doc on this device, as one update. */
async function readLocalDoc(name: string) {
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
    token: async () => (await accessToken()) ?? '',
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

/** Move a board into the account. Returns the account's board id. */
export async function moveBoard(board: LocalBoard, userId: string) {
  const state = await readLocalDoc(localDocName('board', board.id));
  const created = await patient(() => api.createBoard(board.title));
  try {
    // Images first: the drawing refers to them.
    const doc = new Y.Doc();
    Y.applyUpdate(doc, state);
    const ids = [...doc.getMap(DOC.files).keys()];
    doc.destroy();
    const files = boardFiles(board.id);
    for (const fileId of ids) {
      const blob = await files.download(fileId).catch(() => null);
      if (blob) await patient(() => api.uploadFile(created.id, fileId, blob));
    }
    await pushDoc(created.id, state, userId, created.id);
  } catch (err) {
    // Don't leave a half-copied board in the account (this device still has it).
    await api
      .archiveBoard(created.id)
      .then(() => api.eraseBoard(created.id))
      .catch(() => {});
    throw err;
  }
  // Its card picture; without one the card just shows the dots until it's next drawn on.
  if (board.preview) await api.boardPreview(created.id, board.preview).catch(() => {});
  rememberMove('board', board.id, created.id);
  await deleteBoard(board.id);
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
