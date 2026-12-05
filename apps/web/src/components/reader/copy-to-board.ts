import { CaptureUpdateAction, convertToExcalidrawElements } from '@excalidraw/excalidraw';
import type { FileId } from '@excalidraw/excalidraw/element/types';
import type {
  BinaryFileData,
  DataURL,
  ExcalidrawImperativeAPI,
} from '@excalidraw/excalidraw/types';
import { LIMITS, type ReaderMark } from '@mentroo/shared';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { renderToCanvas } from '@/lib/pdf';
import { pathOf, WIDTH } from './pdf-page';

const blobOf = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('no image'))), type, quality),
  );

/** Highlights and pen marks, drawn over the page as they look in the reader. */
function drawMarks(
  canvas: HTMLCanvasElement,
  marks: ReaderMark[],
  scale: number,
  r: { x: number; y: number },
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(scale, 0, 0, scale, -r.x * scale, -r.y * scale);
  for (const m of marks) {
    ctx.save();
    if (m.kind !== 'pen') ctx.globalCompositeOperation = 'multiply';
    if (m.kind === 'highlight') {
      ctx.globalAlpha = 0.38;
      ctx.fillStyle = m.color;
      for (const [x, y, w, h] of m.rects ?? []) ctx.fillRect(x, y, w, h);
    } else {
      ctx.globalAlpha = m.kind === 'marker' ? 0.4 : 1;
      ctx.strokeStyle = m.color;
      ctx.lineWidth = m.width ?? WIDTH.pen;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke(new Path2D(pathOf(m.points ?? [])));
    }
    ctx.restore();
  }
}

const dataUrlOf = (blob: Blob) =>
  new Promise<DataURL>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as DataURL);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });

/**
 * Put a page, or a part of one (in PDF points), on the board as an image, in the middle of
 * what you're looking at, selected. Sharp enough to zoom into; small enough for an image upload.
 */
export async function copyToBoard(
  excalidraw: ExcalidrawImperativeAPI,
  pdf: PDFDocumentProxy,
  pageNumber: number,
  region?: { x: number; y: number; w: number; h: number },
  marks: ReaderMark[] = [],
) {
  const page = await pdf.getPage(pageNumber);
  const full = page.getViewport({ scale: 1 });
  const r = region ?? { x: 0, y: 0, w: full.width, h: full.height };
  // About 2400 px across at most, and twice the page's size for small cut-outs.
  let scale = Math.min(3, 2400 / r.w);
  let blob: Blob | null = null;
  for (let tries = 0; tries < 4 && !blob; tries++) {
    const canvas = await renderToCanvas(page, scale, r);
    drawMarks(canvas, marks, scale, r);
    // Text and diagrams stay crisp as PNG; whole pages (often photos) are smaller as JPEG.
    const b = region ? await blobOf(canvas, 'image/png') : await blobOf(canvas, 'image/jpeg', 0.9);
    if (b.size <= LIMITS.imageBytes) blob = b;
    else scale *= 0.7;
  }
  if (!blob) throw new Error('That part of the page is too large to copy. Try a smaller area.');

  const id = crypto.randomUUID().replaceAll('-', '') as FileId;
  const file: BinaryFileData = {
    id,
    dataURL: await dataUrlOf(blob),
    mimeType: blob.type as BinaryFileData['mimeType'],
    created: Date.now(),
  };
  excalidraw.addFiles([file]);

  const s = excalidraw.getAppState();
  const zoom = s.zoom.value;
  // On the board, a point of the page is a pixel at 100%: an A4 page is about 600 wide.
  const width = r.w;
  const height = r.h;
  const cx = -s.scrollX + s.width / 2 / zoom;
  const cy = -s.scrollY + s.height / 2 / zoom;
  const [image] = convertToExcalidrawElements([
    { type: 'image', fileId: id, x: cx - width / 2, y: cy - height / 2, width, height },
  ]);
  if (!image) return;
  excalidraw.updateScene({
    elements: [...excalidraw.getSceneElementsIncludingDeleted(), image],
    appState: { selectedElementIds: { [image.id]: true } },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
}
