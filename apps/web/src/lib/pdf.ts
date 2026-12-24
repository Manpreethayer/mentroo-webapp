import { type Book, LIMITS } from '@mentroo/shared';
import { truncateText } from '@mentroo/shared/constants';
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
 * Reading a big PDF: fetch only the parts the pages on screen need, in 256 KB pieces, rather
 * than the whole file (PDF.js's default). We fetch the pieces ourselves (`rangeSource`): PDF.js
 * would only ask for pieces if it could read storage's Accept-Ranges header, which storage
 * doesn't expose to the page without its CORS set up for it, and otherwise downloads the whole
 * file before you can jump ahead.
 */
const RANGED = { disableAutoFetch: true, disableStream: true, rangeChunkSize: 256 * 1024 };

/**
 * Hand PDF.js a file a piece at a time: `read(begin, end)` gets bytes [begin, end). Failed
 * pieces are retried, so a dropped connection doesn't leave a page blank for good.
 */
async function rangeSource(
  length: number,
  read: (begin: number, end: number) => Promise<Uint8Array>,
) {
  const { PDFDataRangeTransport } = await pdfjs();
  class Source extends PDFDataRangeTransport {
    override requestDataRange(begin: number, end: number) {
      void (async () => {
        for (let attempt = 0; ; attempt++) {
          try {
            this.onDataRange(begin, await read(begin, end));
            return;
          } catch (err) {
            if (attempt >= 4) {
              console.error('PDF piece failed', begin, end, err);
              return;
            }
            await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
          }
        }
      })();
    }
  }
  return new Source(length, null);
}

/**
 * Reader pages being drawn. PDF.js has one worker per PDF, so anything else (thumbnails) waits
 * until none are: the page you're looking at comes first.
 */
let drawing = 0;
let whenIdle: (() => void)[] = [];
export function drawingPage() {
  drawing++;
  let done = false;
  return () => {
    if (done) return;
    done = true;
    drawing--;
    if (drawing === 0) {
      const waiting = whenIdle;
      whenIdle = [];
      for (const go of waiting) go();
    }
  };
}
export const pagesDrawn = () =>
  drawing === 0 ? Promise.resolve() : new Promise<void>((resolve) => whenIdle.push(resolve));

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
    const [{ getDocument }, opened] = await Promise.all([pdfjs(), api.books.get(bookId)]);
    let url = opened.url;
    const read = async (begin: number, end: number): Promise<Uint8Array> => {
      const res = await fetch(url, { headers: { Range: `bytes=${begin}-${end - 1}` } });
      // The link expired (a book left open for half a day): get a fresh one.
      if (res.status === 403) {
        url = (await api.books.get(bookId)).url;
        throw new Error('link expired');
      }
      if (!res.ok) throw new Error(`storage answered ${res.status}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      // A server that ignores ranges sends the whole file: take the piece asked for.
      return res.status === 206 ? bytes : bytes.subarray(begin, end);
    };
    const range = await rangeSource(opened.book.bytes, read);
    return getDocument({ ...OPTIONS, ...RANGED, range }).promise;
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
    if (!file) throw new Error('This PDF isn’t on this device any more.');
    // Read in place from the browser's storage, a piece at a time (not the whole file into
    // memory: it can be hundreds of MB).
    const range = await rangeSource(
      file.size,
      async (begin, end) => new Uint8Array(await file.slice(begin, end).arrayBuffer()),
    );
    return getDocument({ ...OPTIONS, ...RANGED, range }).promise;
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
  const name =
    truncateText(file.name.replace(/\.pdf$/i, '').trim(), LIMITS.documentName) || 'Untitled';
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

/** Send a file to a signed upload URL. XHR rather than fetch: fetch can't report upload progress. */
export function put(
  url: string,
  headers: Record<string, string>,
  file: Blob,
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
