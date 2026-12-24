import { DOC, LIMITS, truncateText } from '@mentroo/shared/constants';
import { IndexeddbPersistence, storeState } from 'y-indexeddb';
import * as Y from 'yjs';
import { blobToDataUrl, dataUrlToBlob } from '../data-url';
import { readZip, writeZip, type ZipEntry, ZipError } from '../zip';
import {
  boardFiles,
  getBoard,
  getBook,
  getBookFile,
  type LocalBoard,
  type LocalBook,
  listBoards,
  listBooks,
  listCollections,
  localDocName,
  saveBoard,
  saveBook,
  saveCollection,
} from './store';

/**
 * Backups of what's on this device: one zip, readable with any zip tool. Books are their PDFs,
 * boards are `.excalidraw` files (they open on excalidraw.com too), and Mentroo's own copies
 * (`.yjs`: a board's full drawing, a book's notebook) let Import merge them back exactly.
 */

const FORMAT = 'mentroo-backup';
const VERSION = 1;

interface Manifest {
  format: typeof FORMAT;
  version: number;
  exportedAt: string;
  collections?: { id: string; title: string }[];
  boards: (Omit<LocalBoard, 'preview'> & { doc: string; excalidraw: string; preview?: string })[];
  books: (Omit<LocalBook, 'cover'> & { file: string; notebook: string; cover?: string })[];
}

/** A file name from a title: readable, safe everywhere, and unique with a bit of the id. */
const fileName = (title: string, id: string) =>
  `${
    title
      .normalize('NFKD')
      .replace(/[^\w\s.-]+/g, '')
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, 60) || 'Untitled'
  } (${id.slice(0, 8)})`;

/** A Yjs doc kept on this device, as one update. */
async function readDoc(name: string) {
  const doc = new Y.Doc();
  const p = new IndexeddbPersistence(name, doc);
  await p.whenSynced;
  const state = Y.encodeStateAsUpdate(doc) as Uint8Array<ArrayBuffer>;
  await p.destroy();
  doc.destroy();
  return state;
}

/** Merge an update into a Yjs doc kept on this device (nothing in either is lost). */
async function mergeDoc(name: string, update: Uint8Array) {
  const doc = new Y.Doc();
  const p = new IndexeddbPersistence(name, doc);
  await p.whenSynced;
  Y.applyUpdate(doc, update);
  await storeState(p, true);
  await p.destroy();
  doc.destroy();
}

const README = `This is a Mentroo backup: your boards and PDFs from one browser.

  books/       your PDFs, as they were added
  boards/      each board as an .excalidraw file (open it at excalidraw.com, or in Mentroo)
  notebooks/   your highlights, notes, flashcards, bookmarks and progress on each PDF
  *.yjs        Mentroo's own copies, so Import can merge them back exactly

To restore it: open Mentroo, go to On this device, and choose Import.
`;

/** Everything on this device, as a zip. */
export async function exportDevice(onProgress?: (fraction: number) => void) {
  const [boards, books] = await Promise.all([listBoards(), listBooks()]);
  const entries: ZipEntry[] = [];
  const manifest: Manifest = {
    format: FORMAT,
    version: VERSION,
    exportedAt: new Date().toISOString(),
    collections: (await listCollections()).map(({ id, title }) => ({ id, title })),
    boards: [],
    books: [],
  };

  for (const b of boards) {
    const base = `boards/${fileName(b.title, b.id)}`;
    const state = await readDoc(localDocName('board', b.id));
    const doc = new Y.Doc();
    Y.applyUpdate(doc, state);
    const elements = [...doc.getMap<{ isDeleted?: boolean }>(DOC.elements).values()]
      .filter((e) => !e.isDeleted)
      .sort((x, y) => {
        const a = (x as { index?: string }).index ?? '';
        const c = (y as { index?: string }).index ?? '';
        return a < c ? -1 : 1;
      });
    const files: Record<string, unknown> = {};
    const store = boardFiles(b.id);
    for (const [fileId, meta] of doc.getMap<{ mimeType: string; created: number }>(DOC.files)) {
      const blob = await store.download(fileId).catch(() => null);
      if (blob)
        files[fileId] = {
          id: fileId,
          mimeType: meta.mimeType,
          created: meta.created,
          dataURL: await blobToDataUrl(blob),
        };
    }
    doc.destroy();
    const excalidraw = JSON.stringify({
      type: 'excalidraw',
      version: 2,
      source: 'https://mentroo.app',
      elements,
      appState: { viewBackgroundColor: '#ffffff' },
      files,
    });
    entries.push(
      { name: `${base}.yjs`, data: new Blob([state]), compress: true },
      { name: `${base}.excalidraw`, data: new Blob([excalidraw]), compress: true },
    );
    if (b.preview) entries.push({ name: `${base} preview.webp`, data: b.preview });
    const { preview: _, ...rest } = b;
    manifest.boards.push({
      ...rest,
      doc: `${base}.yjs`,
      excalidraw: `${base}.excalidraw`,
      ...(b.preview && { preview: `${base} preview.webp` }),
    });
  }

  for (const b of books) {
    const file = await getBookFile(b.id);
    if (!file) continue;
    const base = fileName(b.name, b.id);
    const notebook = await readDoc(localDocName('notebook', b.id));
    entries.push(
      { name: `books/${base}.pdf`, data: file },
      { name: `notebooks/${base}.yjs`, data: new Blob([notebook]), compress: true },
    );
    if (b.cover) entries.push({ name: `books/${base} cover.jpg`, data: b.cover });
    const { cover: _, ...rest } = b;
    manifest.books.push({
      ...rest,
      file: `books/${base}.pdf`,
      notebook: `notebooks/${base}.yjs`,
      ...(b.cover && { cover: `books/${base} cover.jpg` }),
    });
  }

  entries.unshift(
    { name: 'mentroo.json', data: new Blob([JSON.stringify(manifest, null, 2)]), compress: true },
    { name: 'README.txt', data: new Blob([README]), compress: true },
  );
  const zip = await writeZip(entries, onProgress);
  return { zip, boards: manifest.boards.length, books: manifest.books.length };
}

export interface ImportResult {
  added: { boards: number; books: number };
  merged: { boards: number; books: number };
}

/**
 * Restore a backup on this device. New boards and books are added; ones already here are
 * merged with the backup's copy (the drawing and notebook changes of both are kept).
 */
export async function importBackup(file: Blob): Promise<ImportResult> {
  const zip = await readZip(file);
  const raw = await zip.get('mentroo.json');
  if (!raw) throw new ZipError('That zip isn’t a Mentroo backup.');
  let manifest: Manifest;
  try {
    manifest = JSON.parse(await raw.text());
  } catch {
    throw new ZipError('That backup is damaged.');
  }
  if (manifest.format !== FORMAT) throw new ZipError('That zip isn’t a Mentroo backup.');
  if (manifest.version > VERSION)
    throw new ZipError('That backup is from a newer Mentroo. Reload the page and try again.');

  const result: ImportResult = { added: { boards: 0, books: 0 }, merged: { boards: 0, books: 0 } };
  const bytes = async (name: string) => {
    const b = await zip.get(name);
    return b ? new Uint8Array(await b.arrayBuffer()) : null;
  };

  const folders = new Set((await listCollections()).map((c) => c.id));
  for (const c of manifest.collections ?? []) {
    if (
      typeof c?.id !== 'string' ||
      !/^[0-9a-f-]{36}$/i.test(c.id) ||
      folders.has(c.id) ||
      typeof c.title !== 'string'
    )
      continue;
    await saveCollection({
      id: c.id,
      title: truncateText(c.title.trim(), LIMITS.boardTitle) || 'Untitled',
    });
    folders.add(c.id);
  }
  for (const b of manifest.boards ?? []) {
    if (typeof b?.id !== 'string') continue;
    const state = await bytes(b.doc);
    if (state) await mergeDoc(localDocName('board', b.id), state);
    // Images: from the .excalidraw file (where they are complete).
    const ex = await zip.get(b.excalidraw);
    if (ex) {
      const files = (
        JSON.parse(await ex.text()) as { files?: Record<string, { dataURL?: string }> }
      ).files;
      const store = boardFiles(b.id);
      for (const [fileId, f] of Object.entries(files ?? {}))
        if (f?.dataURL) await store.upload(fileId, dataUrlToBlob(f.dataURL));
    }
    const here = await getBoard(b.id);
    const preview = (b.preview && (await zip.get(b.preview))) || here?.preview;
    await saveBoard({
      id: b.id,
      collectionId: here
        ? here.collectionId
        : b.collectionId && folders.has(b.collectionId)
          ? b.collectionId
          : null,
      title:
        here?.title ??
        (truncateText(String(b.title ?? '').trim(), LIMITS.boardTitle) || 'Untitled board'),
      createdAt: Math.min(here?.createdAt ?? Infinity, Number(b.createdAt) || Date.now()),
      updatedAt: Math.max(here?.updatedAt ?? 0, Number(b.updatedAt) || 0),
      ...(preview && { preview }),
    });
    if (here) result.merged.boards++;
    else result.added.boards++;
  }

  for (const b of manifest.books ?? []) {
    if (typeof b?.id !== 'string') continue;
    const here = await getBook(b.id);
    if (!here) {
      const pdf = await zip.get(b.file);
      if (!pdf) continue;
      const cover = b.cover ? await zip.get(b.cover) : null;
      await saveBook(
        {
          id: b.id,
          name: truncateText(String(b.name ?? '').trim(), LIMITS.documentName) || 'Untitled',
          pages: Number(b.pages) || 1,
          bytes: pdf.size,
          createdAt: Number(b.createdAt) || Date.now(),
          openedAt: Number(b.openedAt) || Date.now(),
          ...(cover && { cover }),
        },
        new Blob([pdf], { type: 'application/pdf' }),
      );
      result.added.books++;
    } else result.merged.books++;
    const notebook = await bytes(b.notebook);
    if (notebook) await mergeDoc(localDocName('notebook', b.id), notebook);
  }
  return result;
}
