import { type Book, LIMITS } from '@mentroo/shared';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import { api } from './api';
import { getBookFile } from './local/store';

type PdfJs = typeof import('pdfjs-dist');

let lib: Promise<PdfJs> | null = null;

/** PDF.js, loaded the first time a PDF is opened (it's big; most visits never need it). */
export function pdfjs() {
  lib ??= import('pdfjs-dist').then((m) => {
    m.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';
    return m;
  });
  return lib;
}

/** Served from our origin by scripts/copy-assets.mjs. */
const OPTIONS = {
  cMapUrl: '/pdfjs/cmaps/',
  cMapPacked: true,
  standardFontDataUrl: '/pdfjs/standard_fonts/',
  wasmUrl: '/pdfjs/wasm/',
  iccUrl: '/pdfjs/iccs/',
  // Our CSP has no eval; PDF.js would try it for fonts and fall back anyway.
  isEvalSupported: false,
};

/**
 * Reading a big book: fetch only the parts the pages on screen need, in 512 KB pieces, rather
 * than the whole file in the background (PDF.js's default). Where storage doesn't allow range
 * requests, it streams the file instead.
 */
const REMOTE = { disableAutoFetch: true, rangeChunkSize: 512 * 1024 };

/** Books kept open at once (a 500 MB book holds a lot of memory); the oldest is closed. */
const KEEP_OPEN = 2;

/** One open copy of each book per tab, shared by the reader, thumbnails and replays. */
const open = new Map<string, Promise<PDFDocumentProxy>>();

/** A book you may read: yours, or one in a reading room you're in. */
export function loadBook(bookId: string) {
  let doc = open.get(bookId);
  if (doc) {
    // Most recently used goes last.
    open.delete(bookId);
    open.set(bookId, doc);
    return doc;
  }
  doc = (async () => {
    const [{ getDocument }, { url }] = await Promise.all([pdfjs(), api.books.get(bookId)]);
    return getDocument({ ...OPTIONS, ...REMOTE, url }).promise;
  })();
  // A failed load can be tried again.
  doc.catch(() => open.delete(bookId));
  open.set(bookId, doc);
  while (open.size > KEEP_OPEN) {
    const oldest = open.keys().next().value as string;
    forgetBook(oldest);
  }
  return doc;
}

/** A book kept on this device (Mentroo without an account). */
export function loadLocalBook(bookId: string) {
  const key = `local:${bookId}`;
  let doc = open.get(key);
  if (doc) {
    open.delete(key);
    open.set(key, doc);
    return doc;
  }
  doc = (async () => {
    const [{ getDocument }, file] = await Promise.all([pdfjs(), getBookFile(bookId)]);
    if (!file) throw new Error('This book isn’t on this device any more.');
    // Read in place from the browser's storage, a piece at a time.
    return getDocument({ ...OPTIONS, url: URL.createObjectURL(file) }).promise;
  })();
  doc.catch(() => open.delete(key));
  open.set(key, doc);
  while (open.size > KEEP_OPEN) forgetBook(open.keys().next().value as string);
  return doc;
}

/** Close a book that was deleted or taken off the board. */
export function forgetBook(bookId: string) {
  const doc = open.get(bookId);
  open.delete(bookId);
  void doc?.then((d) => d.loadingTask.destroy()).catch(() => {});
}

export class PdfUploadError extends Error {}

/** Page one, small, as a JPEG: the book's cover in the library. */
async function coverOf(pdf: PDFDocumentProxy) {
  const page = await pdf.getPage(1);
  const v = page.getViewport({ scale: 1 });
  const canvas = await renderToCanvas(page, 360 / v.width);
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8));
}

/**
 * Add a book to your library: read its page count here (and that it is a PDF at all) and draw
 * its cover, then send the bytes straight to storage, then let the API check them.
 */
/**
 * Open a PDF the person picked, check it's one we can read, and draw its cover. Read from the
 * file where it is (a blob URL), not copied into memory: books can be hundreds of MB.
 */
export async function readPdfFile(file: File) {
  if (file.size > LIMITS.documentBytes)
    throw new PdfUploadError(
      `That PDF is ${Math.round(file.size / 1024 / 1024)} MB. The limit is ${LIMITS.documentBytes / 1024 / 1024} MB.`,
    );
  const { getDocument } = await pdfjs();
  try {
    const local = URL.createObjectURL(file);
    const pdf = await getDocument({ ...OPTIONS, url: local }).promise.finally(() =>
      setTimeout(() => URL.revokeObjectURL(local), 60_000),
    );
    const pages = pdf.numPages;
    const cover = await coverOf(pdf).catch(() => null);
    await pdf.loadingTask.destroy();
    return { pages, cover };
  } catch (err) {
    if ((err as Error).name === 'PasswordException')
      throw new PdfUploadError('That PDF is locked with a password. Unlock it and try again.');
    throw new PdfUploadError('That file isn’t a PDF we can open.');
  }
}

export async function uploadBook(
  file: File,
  onProgress: (fraction: number) => void,
): Promise<Book> {
  const { pages, cover } = await readPdfFile(file);
  const name = file.name.replace(/\.pdf$/i, '').slice(0, LIMITS.documentName) || 'Untitled';
  const { book, uploadUrl, uploadHeaders } = await api.books.create({
    name,
    bytes: file.size,
    pages,
  });
  await put(uploadUrl, uploadHeaders, file, onProgress);
  const ready = await api.books.ready(book.id);
  // A missing cover only means a plain one in the library.
  if (!cover) return ready;
  const covered = await api.books.setCover(book.id, cover).then(
    () => true,
    () => false,
  );
  return covered ? (await api.books.get(book.id)).book : ready;
}

/** Give a book that has none a cover, from the copy already open (books added before covers). */
export async function addMissingCover(bookId: string, pdf: PDFDocumentProxy) {
  const cover = await coverOf(pdf).catch(() => null);
  if (cover) await api.books.setCover(bookId, cover).catch(() => {});
}

/** XHR rather than fetch: fetch can't report upload progress. */
function put(
  url: string,
  headers: Record<string, string>,
  file: File,
  onProgress: (fraction: number) => void,
) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () =>
      xhr.status < 300
        ? resolve()
        : reject(new PdfUploadError('The upload was refused. Try again in a moment.'));
    xhr.onerror = () => reject(new PdfUploadError('The upload failed. Check your connection.'));
    xhr.send(file);
  });
}

/** Text of each page, for search; fetched once per PDF, a few pages at a time. */
const texts = new WeakMap<PDFDocumentProxy, Promise<string>[]>();

export function pageText(pdf: PDFDocumentProxy, pageNumber: number) {
  let list = texts.get(pdf);
  if (!list) {
    list = [];
    texts.set(pdf, list);
  }
  list[pageNumber - 1] ??= pdf
    .getPage(pageNumber)
    .then((p) => p.getTextContent())
    .then((c) =>
      c.items
        .map((i) => ('str' in i ? i.str + (i.hasEOL ? '\n' : '') : ''))
        .join('')
        .replace(/\s+/g, ' '),
    )
    .catch(() => '');
  return list[pageNumber - 1] as Promise<string>;
}

/** Draw a page (or a part of it, in PDF points) into a canvas at `scale`. */
export async function renderToCanvas(
  page: PDFPageProxy,
  scale: number,
  region?: { x: number; y: number; w: number; h: number },
) {
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  const r = region ?? { x: 0, y: 0, w: viewport.width / scale, h: viewport.height / scale };
  canvas.width = Math.max(1, Math.round(r.w * scale));
  canvas.height = Math.max(1, Math.round(r.h * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({
    canvas,
    canvasContext: ctx,
    viewport,
    transform: [1, 0, 0, 1, -r.x * scale, -r.y * scale],
  }).promise;
  return canvas;
}
