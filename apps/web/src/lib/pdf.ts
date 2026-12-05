import { type BoardDocument, LIMITS } from '@mentroo/shared';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import { api } from './api';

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

/** One open copy of each PDF per tab, shared by the reader, thumbnails and replays. */
const open = new Map<string, Promise<PDFDocumentProxy>>();

export function loadBoardPdf(boardId: string, documentId: string) {
  const key = `${boardId}/${documentId}`;
  let doc = open.get(key);
  if (!doc) {
    doc = (async () => {
      const [{ getDocument }, { url }] = await Promise.all([
        pdfjs(),
        api.documents.url(boardId, documentId),
      ]);
      return getDocument({ ...OPTIONS, url }).promise;
    })();
    // A failed load can be tried again.
    doc.catch(() => open.delete(key));
    open.set(key, doc);
  }
  return doc;
}

/** Close a PDF that was removed from the board. */
export function forgetPdf(boardId: string, documentId: string) {
  const key = `${boardId}/${documentId}`;
  const doc = open.get(key);
  open.delete(key);
  void doc?.then((d) => d.loadingTask.destroy()).catch(() => {});
}

export class PdfUploadError extends Error {}

/**
 * Add a PDF to the board: read its page count here (and that it is a PDF at all), then send
 * the bytes straight to storage, then let the API check them.
 */
export async function uploadPdf(
  boardId: string,
  file: File,
  onProgress: (fraction: number) => void,
): Promise<BoardDocument> {
  if (file.size > LIMITS.documentBytes)
    throw new PdfUploadError(
      `That PDF is ${Math.round(file.size / 1024 / 1024)} MB. The limit is ${LIMITS.documentBytes / 1024 / 1024} MB.`,
    );
  const { getDocument } = await pdfjs();
  let pages: number;
  try {
    const pdf = await getDocument({ ...OPTIONS, data: new Uint8Array(await file.arrayBuffer()) })
      .promise;
    pages = pdf.numPages;
    await pdf.loadingTask.destroy();
  } catch (err) {
    if ((err as Error).name === 'PasswordException')
      throw new PdfUploadError('That PDF is locked with a password. Unlock it and try again.');
    throw new PdfUploadError('That file isn’t a PDF we can open.');
  }
  const name = file.name.replace(/\.pdf$/i, '').slice(0, LIMITS.documentName) || 'Untitled';
  const { document, uploadUrl } = await api.documents.create(boardId, {
    name,
    bytes: file.size,
    pages,
  });
  await put(uploadUrl, file, onProgress);
  return api.documents.ready(boardId, document.id);
}

/** XHR rather than fetch: fetch can't report upload progress. */
function put(url: string, file: File, onProgress: (fraction: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.setRequestHeader('content-type', 'application/pdf');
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
