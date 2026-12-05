'use client';

import type { ReaderMark } from '@mentroo/shared';
import { Copy, NotebookPen } from 'lucide-react';
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { pdfjs } from '@/lib/pdf';
import { cn } from '@/lib/utils';
import { COLORS } from './colors';

export type ReaderTool = 'select' | 'highlight' | 'pen' | 'marker' | 'eraser' | 'laser' | 'snip';

export interface Size {
  w: number;
  h: number;
}

export interface Laser {
  id: number;
  color: string;
  x: number;
  y: number;
}

/** Room a highlight's card needs below it, else it opens above. */
const CARD_H = 250;

/** Stroke widths in PDF points (1/72 inch), so a mark is the same on every screen and zoom. */
export const WIDTH = { pen: 1.6, marker: 11 } as const;

/** The largest canvas we draw a page into: past this, browsers fail or crawl. */
const MAX_PIXELS = 16_000_000;
/** Zooming re-renders the page once it settles; until then the old render is stretched. */
const RERENDER_MS = 140;

const round = (v: number) => Math.round(v * 10) / 10;

/** A smooth path through the points (quadratic curves through the midpoints). */
export function pathOf(p: number[]) {
  if (p.length < 4) return `M${p[0]} ${p[1]}l0.01 0`;
  let d = `M${p[0]} ${p[1]}`;
  for (let i = 2; i < p.length - 2; i += 2) {
    const mx = ((p[i] as number) + (p[i + 2] as number)) / 2;
    const my = ((p[i + 1] as number) + (p[i + 3] as number)) / 2;
    d += `Q${p[i]} ${p[i + 1]} ${round(mx)} ${round(my)}`;
  }
  return `${d}L${p[p.length - 2]} ${p[p.length - 1]}`;
}

/** Whether a point is within `r` of a mark (eraser). */
function hits(m: ReaderMark, x: number, y: number, r: number) {
  if (m.rects)
    return m.rects.some(
      ([rx, ry, rw, rh]) => x >= rx - r && x <= rx + rw + r && y >= ry - r && y <= ry + rh + r,
    );
  const p = m.points ?? [];
  const reach = r + (m.width ?? WIDTH.pen) / 2;
  for (let i = 0; i < p.length - 1; i += 2) {
    const ax = p[i] as number;
    const ay = p[i + 1] as number;
    const bx = (p[i + 2] ?? ax) as number;
    const by = (p[i + 3] ?? ay) as number;
    const dx = bx - ax;
    const dy = by - ay;
    const t =
      dx || dy
        ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)))
        : 0;
    if (Math.hypot(x - (ax + t * dx), y - (ay + t * dy)) <= reach) return true;
  }
  return false;
}

/** Highlight boxes from a text selection, one per line (the browser gives one per text run). */
function lineRects(rects: DOMRect[], origin: DOMRect, scale: number) {
  const boxes = rects
    .filter((r) => r.width > 1 && r.height > 1)
    .map((r) => ({
      x: (r.left - origin.left) / scale,
      y: (r.top - origin.top) / scale,
      w: r.width / scale,
      h: r.height / scale,
    }))
    .filter(
      (b) =>
        b.x + b.w > 0 && b.y + b.h > 0 && b.x < origin.width / scale && b.y < origin.height / scale,
    )
    .sort((a, b) => a.y - b.y || a.x - b.x);
  const lines: typeof boxes = [];
  for (const b of boxes) {
    const last = lines[lines.length - 1];
    if (
      last &&
      Math.abs(last.y - b.y) < Math.min(last.h, b.h) * 0.5 &&
      b.x <= last.x + last.w + 4
    ) {
      const right = Math.max(last.x + last.w, b.x + b.w);
      const bottom = Math.max(last.y + last.h, b.y + b.h);
      last.y = Math.min(last.y, b.y);
      last.w = right - last.x;
      last.h = bottom - last.y;
    } else lines.push({ ...b });
  }
  return lines.map(
    (b) => [round(b.x), round(b.y), round(b.w), round(b.h)] as [number, number, number, number],
  );
}

export const MarkShape = memo(function MarkShape({ mark }: { mark: ReaderMark }) {
  if (mark.kind === 'highlight')
    return (
      <g fill={mark.color} opacity={0.38} style={{ mixBlendMode: 'multiply' }}>
        {mark.rects?.map(([x, y, w, h]) => (
          <rect key={`${x},${y}`} x={x} y={y} width={w} height={h} rx={1.5} />
        ))}
      </g>
    );
  return (
    <path
      d={pathOf(mark.points ?? [])}
      fill="none"
      stroke={mark.color}
      strokeWidth={mark.width ?? WIDTH.pen}
      strokeLinecap="round"
      strokeLinejoin="round"
      opacity={mark.kind === 'marker' ? 0.4 : 1}
      style={mark.kind === 'marker' ? { mixBlendMode: 'multiply' } : undefined}
    />
  );
});

/**
 * One PDF page: the picture (canvas), the text (an invisible layer you can select and search),
 * the marks everyone made (SVG, in PDF points), and whatever tool is in hand.
 */
export function PdfPage({
  pdf,
  number,
  scale,
  size,
  visible,
  marks,
  tool,
  color,
  query,
  lasers,
  onSize,
  onAdd,
  onRemove,
  onLaser,
  onSnip,
  picked,
  onPick,
  card,
  onMissingText,
  highlightColor = COLORS[0].value,
  className,
}: {
  pdf: PDFDocumentProxy;
  number: number;
  /** CSS pixels per PDF point. */
  scale: number;
  /** The page's size in points (a guess until the page loads). */
  size: Size;
  /** On screen or close to it: render it. Off screen pages are placeholders. */
  visible: boolean;
  marks: [string, ReaderMark][];
  tool: ReaderTool;
  color: string;
  query?: string;
  lasers?: Laser[];
  onSize?: (number: number, size: Size) => void;
  /** Returns the new mark's id (null if it couldn't be made). */
  onAdd?: (
    mark: Pick<ReaderMark, 'kind' | 'color' | 'width' | 'rects' | 'points' | 'text'>,
  ) => string | null | undefined;
  /** A highlight from before its words were kept: here they are, read off the page. */
  onMissingText?: (id: string, text: string) => void;
  /** The highlighter's colour, for highlights made from the selection menu. */
  highlightColor?: string;
  onRemove?: (ids: string[]) => void;
  onLaser?: (at: { x: number; y: number } | null) => void;
  onSnip?: (region: { x: number; y: number; w: number; h: number }) => void;
  /** The highlight whose card is open on this page, if any. */
  picked?: string | null;
  /** Clicking a highlight opens its card (null: clicked off any). */
  onPick?: (id: string | null) => void;
  /** The open highlight's card, shown under it. */
  card?: React.ReactNode;
  className?: string;
}) {
  const [page, setPage] = useState<PDFPageProxy | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const canvasBox = useRef<HTMLDivElement>(null);
  const textBox = useRef<HTMLDivElement>(null);
  const [settled, setSettled] = useState(scale);

  // Wait for the zoom to settle before redrawing at the new size.
  useEffect(() => {
    if (settled === scale) return;
    const t = setTimeout(() => setSettled(scale), RERENDER_MS);
    return () => clearTimeout(t);
  }, [scale, settled]);

  useEffect(() => {
    if (!visible || page) return;
    let cancelled = false;
    pdf.getPage(number).then(
      (p) => {
        if (cancelled) return;
        setPage(p);
        const v = p.getViewport({ scale: 1 });
        onSize?.(number, { w: v.width, h: v.height });
      },
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [pdf, number, visible, page, onSize]);

  // The picture. A new canvas replaces the old one only once it's drawn (no flash).
  useEffect(() => {
    const box = canvasBox.current;
    if (!page || !visible || !box) return;
    const viewport = page.getViewport({ scale: settled });
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const fit = Math.min(1, Math.sqrt(MAX_PIXELS / (viewport.width * viewport.height * dpr * dpr)));
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width * dpr * fit);
    canvas.height = Math.floor(viewport.height * dpr * fit);
    canvas.className = 'absolute inset-0 size-full';
    const k = dpr * fit;
    let task: RenderTask | null = page.render({
      canvas,
      viewport,
      transform: k === 1 ? undefined : [k, 0, 0, k, 0, 0],
    });
    task.promise.then(
      () => {
        task = null;
        box.replaceChildren(canvas);
      },
      () => {},
    );
    return () => task?.cancel();
  }, [page, visible, settled]);

  // The text, for selecting, highlighting and search.
  const [textReady, setTextReady] = useState(0);
  useEffect(() => {
    const box = textBox.current;
    if (!page || !visible || !box) return;
    let cancelled = false;
    let layer: { cancel(): void } | null = null;
    void pdfjs().then(({ TextLayer }) => {
      if (cancelled) return;
      const div = document.createElement('div');
      div.className = 'textLayer';
      const viewport = page.getViewport({ scale: settled });
      const t = new TextLayer({
        textContentSource: page.streamTextContent(),
        container: div,
        viewport,
      });
      layer = t;
      t.render().then(
        () => {
          if (cancelled) return;
          // Lets a selection end past the last line without jumping to the page's start.
          const end = document.createElement('div');
          end.className = 'endOfContent';
          div.append(end);
          box.replaceChildren(div);
          setTextReady((n) => n + 1);
        },
        () => {},
      );
    });
    return () => {
      cancelled = true;
      layer?.cancel();
    };
  }, [page, visible, settled]);

  // Search: mark the words where they appear on the page (within a run of text).
  useEffect(() => {
    void textReady;
    const spans = textBox.current?.querySelectorAll<HTMLElement>(
      '.textLayer span:not(.markedContent)',
    );
    if (!spans) return;
    const q = query?.trim().toLowerCase() ?? '';
    for (const span of spans) {
      const text = span.dataset.text ?? span.textContent ?? '';
      const lower = text.toLowerCase();
      if (q.length < 2 || !lower.includes(q)) {
        if (span.dataset.text !== undefined) {
          span.textContent = text;
          delete span.dataset.text;
        }
        continue;
      }
      span.dataset.text = text;
      const parts: Node[] = [];
      let from = 0;
      for (let i = lower.indexOf(q); i >= 0; i = lower.indexOf(q, i + q.length)) {
        parts.push(document.createTextNode(text.slice(from, i)));
        const mark = document.createElement('mark');
        mark.className = 'search-hit';
        mark.textContent = text.slice(i, i + q.length);
        parts.push(mark);
        from = i + q.length;
      }
      parts.push(document.createTextNode(text.slice(from)));
      span.replaceChildren(...parts);
    }
  }, [query, textReady]);

  /* ------------------------------------------------------------ tools */

  const [stroke, setStroke] = useState<number[] | null>(null);
  const [snip, setSnip] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const drawing = useRef(false);

  const at = (e: React.PointerEvent) => {
    const r = root.current?.getBoundingClientRect();
    if (!r) return { x: 0, y: 0 };
    return { x: round((e.clientX - r.left) / scale), y: round((e.clientY - r.top) / scale) };
  };

  const erase = (x: number, y: number) => {
    const r = 9 / scale;
    const gone = marks.filter(([, m]) => hits(m, x, y, r)).map(([id]) => id);
    if (gone.length) onRemove?.(gone);
  };

  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = true;
    const { x, y } = at(e);
    if (tool === 'pen' || tool === 'marker') setStroke([x, y]);
    if (tool === 'eraser') erase(x, y);
    if (tool === 'snip') setSnip({ x0: x, y0: y, x1: x, y1: y });
  };

  const onMove = (e: React.PointerEvent) => {
    const { x, y } = at(e);
    if (tool === 'laser') onLaser?.({ x, y });
    if (!drawing.current) return;
    if (tool === 'pen' || tool === 'marker')
      setStroke((s) => {
        if (!s) return s;
        const lx = s[s.length - 2] as number;
        const ly = s[s.length - 1] as number;
        return Math.hypot(x - lx, y - ly) * scale < 2 ? s : [...s, x, y];
      });
    if (tool === 'eraser') erase(x, y);
    if (tool === 'snip') setSnip((s) => s && { ...s, x1: x, y1: y });
  };

  const onUp = () => {
    if (!drawing.current) return;
    drawing.current = false;
    if (stroke && stroke.length >= 2 && (tool === 'pen' || tool === 'marker'))
      onAdd?.({ kind: tool, color, width: WIDTH[tool], points: stroke });
    setStroke(null);
    if (snip) {
      const region = {
        x: Math.min(snip.x0, snip.x1),
        y: Math.min(snip.y0, snip.y1),
        w: Math.abs(snip.x1 - snip.x0),
        h: Math.abs(snip.y1 - snip.y0),
      };
      setSnip(null);
      if (region.w * scale > 8 && region.h * scale > 8) onSnip?.(region);
    }
  };

  /** Highlighter: whatever text was just selected on this page becomes a highlight. */
  /**
   * On the text: the highlighter turns what was just selected into a highlight (with its
   * words); a plain click on a highlight opens its card.
   */
  /** What's selected on this page's text: its lines (in points) and its words. */
  const readSelection = useCallback(() => {
    const sel = window.getSelection();
    const origin = root.current?.getBoundingClientRect();
    if (!sel || sel.isCollapsed || !sel.rangeCount || !origin) return null;
    const range = sel.getRangeAt(0);
    if (
      !textBox.current?.contains(range.commonAncestorContainer) &&
      !textBox.current?.contains(range.startContainer)
    )
      return null;
    const rects = lineRects([...range.getClientRects()], origin, scale);
    const text = sel.toString().replace(/\s+/g, ' ').trim().slice(0, 2000);
    return rects.length ? { rects, text } : null;
  }, [scale]);

  // A selection waiting for you to say what to do with it (the menu over it).
  const [pending, setPending] = useState<ReturnType<typeof readSelection>>(null);
  const dragging = useRef(false);
  const textTool = tool === 'select' || tool === 'highlight';
  // Phones select with a long press and handles, not a drag we see end: follow the selection.
  useEffect(() => {
    if (!textTool) {
      setPending(null);
      return;
    }
    let t: ReturnType<typeof setTimeout>;
    const on = () => {
      clearTimeout(t);
      t = setTimeout(() => {
        if (!dragging.current) setPending(readSelection());
      }, 250);
    };
    document.addEventListener('selectionchange', on);
    return () => {
      clearTimeout(t);
      document.removeEventListener('selectionchange', on);
    };
  }, [textTool, readSelection]);

  const highlight = (color: string, then?: (id: string) => void) => {
    if (!pending) return;
    const id = onAdd?.({
      kind: 'highlight',
      color,
      rects: pending.rects,
      ...(pending.text && { text: pending.text }),
    });
    window.getSelection()?.removeAllRanges();
    setPending(null);
    if (id) then?.(id);
  };

  /**
   * On the text: the highlighter turns a selection made with the mouse straight into a
   * highlight; otherwise a selection gets a small menu (highlight, note, copy). A plain click on
   * a highlight opens its card.
   */
  const onTextUp = (e: React.PointerEvent) => {
    dragging.current = false;
    const got = readSelection();
    if (!got) {
      const origin = root.current?.getBoundingClientRect();
      if (!origin) return;
      const x = (e.clientX - origin.left) / scale;
      const y = (e.clientY - origin.top) / scale;
      const hit = [...marks]
        .reverse()
        .find(([, m]) => m.kind === 'highlight' && hits(m, x, y, 1 / scale));
      onPick?.(hit?.[0] ?? null);
      setPending(null);
      return;
    }
    if (tool === 'highlight' && e.pointerType === 'mouse') {
      onAdd?.({ kind: 'highlight', color, rects: got.rects, ...(got.text && { text: got.text }) });
      window.getSelection()?.removeAllRanges();
      setPending(null);
    } else setPending(got);
  };

  // A highlight from before its words were kept: read them off the page once it's open.
  const pickedForText = picked ? marks.find(([id]) => id === picked)?.[1] : undefined;
  useEffect(() => {
    void textReady;
    if (!picked || !pickedForText?.rects || pickedForText.text || !onMissingText) return;
    const origin = root.current?.getBoundingClientRect();
    const spans = textBox.current?.querySelectorAll<HTMLElement>(
      '.textLayer span:not(.markedContent)',
    );
    if (!origin || !spans?.length) return;
    const words: string[] = [];
    for (const span of spans) {
      const r = span.getBoundingClientRect();
      const cx = (r.left + r.width / 2 - origin.left) / scale;
      const cy = (r.top + r.height / 2 - origin.top) / scale;
      if (
        pickedForText.rects.some(([x, y, w, h]) => cx >= x && cx <= x + w && cy >= y && cy <= y + h)
      )
        words.push(span.textContent ?? '');
    }
    const text = words.join(' ').replace(/\s+/g, ' ').trim();
    if (text) onMissingText(picked, text.slice(0, 2000));
  }, [picked, pickedForText, textReady, scale, onMissingText]);

  // Where the open card sits: under its highlight's last line, inside the page.
  const pickedMark = picked ? marks.find(([id]) => id === picked)?.[1] : undefined;
  const lastRect = pickedMark?.rects?.[pickedMark.rects.length - 1];

  const textTools = tool === 'select' || tool === 'highlight';
  const width = size.w * scale;
  const height = size.h * scale;

  return (
    <div
      ref={root}
      data-page={number}
      className={cn('reader-page relative bg-white shadow-sm ring-1 ring-black/5', className)}
      style={
        {
          width,
          height,
          '--total-scale-factor': settled,
          '--zoom-k': scale / settled,
        } as React.CSSProperties
      }
    >
      <div ref={canvasBox} className="absolute inset-0" />
      {visible && (
        <svg
          viewBox={`0 0 ${size.w} ${size.h}`}
          className="pointer-events-none absolute inset-0 size-full"
          aria-hidden
        >
          {marks.map(([id, m]) => (
            <MarkShape key={id} mark={m} />
          ))}
          {stroke && (
            <MarkShape
              mark={{
                doc: '',
                page: number,
                kind: tool === 'marker' ? 'marker' : 'pen',
                color,
                width: tool === 'marker' ? WIDTH.marker : WIDTH.pen,
                points: stroke,
                by: '',
                at: 0,
              }}
            />
          )}
          {snip && (
            <rect
              x={Math.min(snip.x0, snip.x1)}
              y={Math.min(snip.y0, snip.y1)}
              width={Math.abs(snip.x1 - snip.x0)}
              height={Math.abs(snip.y1 - snip.y0)}
              fill="rgb(186 245 78 / 0.15)"
              stroke="#4d7c0f"
              strokeWidth={1.2 / scale}
              strokeDasharray={`${4 / scale} ${3 / scale}`}
            />
          )}
          {pickedMark?.rects?.map(([x, y, w, h]) => (
            <rect
              key={`picked${x},${y}`}
              x={x - 1}
              y={y - 1}
              width={w + 2}
              height={h + 2}
              rx={2}
              fill="none"
              stroke={pickedMark.color}
              strokeWidth={1.5 / scale}
            />
          ))}
          {lasers?.map((l) => (
            <circle
              key={l.id}
              cx={l.x}
              cy={l.y}
              r={5 / scale}
              fill={l.color}
              className="reader-laser"
            />
          ))}
        </svg>
      )}
      <div
        ref={textBox}
        onPointerDown={() => {
          dragging.current = true;
          setPending(null);
        }}
        onPointerUp={onTextUp}
        className={cn(
          'reader-text absolute inset-0 origin-top-left',
          textTools ? '' : 'pointer-events-none select-none',
          tool === 'highlight' && 'reader-highlighting',
        )}
        style={{ transform: scale === settled ? undefined : `scale(${scale / settled})` }}
      />
      {!textTools && (
        <div
          className={cn(
            'absolute inset-0 touch-none',
            tool === 'laser' && 'cursor-none',
            tool === 'eraser' && 'reader-eraser',
            tool === 'snip' && 'cursor-crosshair',
            (tool === 'pen' || tool === 'marker') && 'cursor-crosshair',
          )}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onPointerLeave={() => tool === 'laser' && onLaser?.(null)}
        />
      )}
      {card && lastRect && (
        <div
          className="absolute z-20"
          style={
            // Near the foot of the page it opens above the highlight, so it stays on the page.
            (lastRect[1] + lastRect[3]) * scale + CARD_H > height &&
            (pickedMark?.rects?.[0]?.[1] ?? 0) * scale > CARD_H
              ? {
                  left: Math.max(4, Math.min(lastRect[0] * scale, width - 292)),
                  top: (pickedMark?.rects?.[0]?.[1] ?? 0) * scale - 6,
                  transform: 'translateY(-100%)',
                }
              : {
                  left: Math.max(4, Math.min(lastRect[0] * scale, width - 292)),
                  top: (lastRect[1] + lastRect[3]) * scale + 6,
                }
          }
        >
          {card}
        </div>
      )}
      {pending && onAdd && (
        <SelectionMenu
          style={{
            left: Math.max(4, Math.min((pending.rects[0]?.[0] ?? 0) * scale, width - 300)),
            ...((pending.rects[0]?.[1] ?? 0) * scale > 52
              ? { top: (pending.rects[0]?.[1] ?? 0) * scale - 46 }
              : {
                  top:
                    ((pending.rects.at(-1)?.[1] ?? 0) + (pending.rects.at(-1)?.[3] ?? 0)) * scale +
                    6,
                }),
          }}
          color={highlightColor}
          onHighlight={(c) => highlight(c)}
          onNote={() => highlight(highlightColor, (id) => onPick?.(id))}
          onCopy={async () => {
            try {
              await navigator.clipboard.writeText(pending.text);
              toast.success('Copied');
            } catch {
              toast.error('Copying was blocked. Use Ctrl/⌘+C.');
            }
          }}
        />
      )}
    </div>
  );
}

/** Over a text selection: highlight it in a colour, highlight it with a note, or copy it. */
function SelectionMenu({
  style,
  color,
  onHighlight,
  onNote,
  onCopy,
}: {
  style: React.CSSProperties;
  color: string | null;
  onHighlight: (color: string) => void;
  onNote: () => void;
  onCopy: () => void;
}) {
  return (
    <div
      role="toolbar"
      aria-label="Selected text"
      className="absolute z-30 flex items-center gap-1 rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg"
      style={style}
      // Choosing mustn't clear the selection first.
      onMouseDown={(e) => e.preventDefault()}
      onPointerUp={(e) => e.stopPropagation()}
    >
      {COLORS.slice(0, 5).map((c) => (
        <button
          key={c.value}
          type="button"
          aria-label={`Highlight ${c.name.toLowerCase()}`}
          title={`Highlight ${c.name.toLowerCase()}`}
          onClick={() => onHighlight(c.value)}
          className={cn(
            'size-6 rounded-full border border-black/15 transition-transform hover:scale-110 dark:border-white/25',
            c.value === color && 'ring-2 ring-foreground/70 ring-offset-2 ring-offset-popover',
          )}
          style={{ background: c.value }}
        />
      ))}
      <span className="mx-0.5 h-5 w-px bg-border" aria-hidden />
      <button
        type="button"
        onClick={onNote}
        className="flex h-7 items-center gap-1 rounded-md px-2 text-xs hover:bg-accent [&_svg]:size-3.5"
      >
        <NotebookPen /> Note
      </button>
      <button
        type="button"
        onClick={onCopy}
        className="flex h-7 items-center gap-1 rounded-md px-2 text-xs hover:bg-accent [&_svg]:size-3.5"
      >
        <Copy /> Copy
      </button>
    </div>
  );
}
