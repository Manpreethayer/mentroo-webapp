'use client';

import { Eraser, Highlighter, MousePointer2, Pencil, Redo2, Trash2, Undo2 } from 'lucide-react';
import { memo, type PointerEvent, useContext, useRef, useState } from 'react';
import { inkCursor } from '@/lib/ink-cursor';
import type { SketchPoint, SketchStroke } from '@/lib/local/start';
import { cn } from '@/lib/utils';
import styles from './desk.module.css';
import { SketchHint } from './sketch-hint';
import { SketchContext } from './sketch-provider';
import { StartButton } from './start-button';

const tools = [
  ['Select', MousePointer2],
  ['Pen', Pencil],
  ['Marker', Highlighter],
  ['Eraser', Eraser],
] as const;
type Tool = (typeof tools)[number][0];
const colors = [
  ['Ink', '#1e1e1e'],
  ['Blue', '#1971c2'],
  ['Violet', '#6741d9'],
  ['Red', '#e03131'],
  ['Green', '#2f9e44'],
  ['Orange', '#f08c00'],
] as const;
const action =
  'inline-flex size-10 cursor-pointer items-center justify-center rounded-xl transition-colors hover:bg-muted aria-pressed:bg-brand-fill aria-pressed:text-brand-fill-foreground disabled:cursor-default disabled:opacity-35 disabled:hover:bg-transparent [&_svg]:size-[18px]';

interface Gesture {
  id: number;
  tool: Tool;
  origin: SketchPoint;
  box: DOMRect;
  points: SketchPoint[];
  target: SVGGraphicsElement | null;
  removed: Set<number>;
}

// Screen coordinates keep the same scale as the editor. The drawing stays centred on resize.
function position(box: DOMRect, e: { clientX: number; clientY: number }): SketchPoint {
  const round = (v: number) => Math.round(v * 10) / 10;
  return [
    round(Math.max(0, Math.min(box.width, e.clientX - box.left)) - box.width / 2),
    round(Math.max(0, Math.min(box.height, e.clientY - box.top)) - box.height / 2),
  ];
}

function paint(ink: string, marker: boolean) {
  return {
    stroke: ink,
    strokeWidth: marker ? 12 : 3,
    opacity: marker ? 0.38 : 1,
    className: 'dark:[filter:invert(93%)_hue-rotate(180deg)]',
  };
}

// A fast stroke can start Chromium's fling detection and swallow the next button tap.
// Pointer events handle drawing. Cancel native touch gestures only on the pad itself.
function bindSketchTouch(pad: SVGSVGElement | null) {
  if (!pad) return;
  const preventGesture = (event: TouchEvent) => {
    if (event.cancelable) event.preventDefault();
  };
  pad.addEventListener('touchstart', preventGesture, { passive: false });
  return () => pad.removeEventListener('touchstart', preventGesture);
}

/** The current polyline is updated directly. React only commits completed gestures. */
export function SketchBoard() {
  const sketch = useContext(SketchContext);
  if (!sketch) throw new Error('SketchBoard needs a SketchProvider.');
  const { strokes, setStrokes, starting } = sketch;
  const [selectedTool, setTool] = useState<Tool>('Pen');
  const tool =
    !strokes.length && (selectedTool === 'Select' || selectedTool === 'Eraser')
      ? 'Pen'
      : selectedTool;
  const [inks, setInks] = useState({ Pen: '#1e1e1e', Marker: '#f08c00' });
  const drawingTool = tool === 'Marker' ? 'Marker' : 'Pen';
  const ink = inks[drawingTool];
  const [past, setPast] = useState<SketchStroke[][]>([]);
  const [future, setFuture] = useState<SketchStroke[][]>([]);
  const current = useRef<Gesture | null>(null);
  const preview = useRef<SVGPolylineElement>(null);
  const [dragging, setDragging] = useState(false);
  const busy = dragging || starting;
  const commit = (next: SketchStroke[]) => {
    setPast([...past.slice(-49), strokes]);
    setFuture([]);
    setStrokes(next);
  };
  const undo = () => {
    if (!past.length || busy) return;
    setStrokes(past[past.length - 1]);
    setPast(past.slice(0, -1));
    setFuture([...future, strokes]);
  };
  const redo = () => {
    if (!future.length || busy) return;
    setStrokes(future[future.length - 1]);
    setFuture(future.slice(0, -1));
    setPast([...past, strokes]);
  };
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const gesture = current.current;
    if (!gesture || gesture.id !== e.pointerId) return;
    const svg = e.currentTarget;
    if (gesture.tool === 'Select') {
      const [x, y] = position(gesture.box, e);
      gesture.target?.setAttribute(
        'transform',
        `translate(${x - gesture.origin[0]} ${y - gesture.origin[1]})`,
      );
    } else if (gesture.tool === 'Eraser') {
      const hit = document
        .elementFromPoint(e.clientX, e.clientY)
        ?.closest<SVGGElement>('[data-stroke]');
      if (hit && svg.contains(hit)) {
        gesture.removed.add(Number(hit.dataset.stroke));
        hit.style.visibility = 'hidden';
      }
    } else {
      // Preserve high-frequency stylus samples even when the browser batches events.
      const samples = e.nativeEvent.getCoalescedEvents?.();
      for (const sample of samples?.length ? samples : [e]) {
        const [px, py] = position(gesture.box, sample);
        const last = gesture.points.at(-1);
        if (last && Math.hypot(last[0] - px, last[1] - py) < 0.4) continue;
        gesture.points.push([px, py]);
        const p = svg.createSVGPoint();
        p.x = px;
        p.y = py;
        preview.current?.points.appendItem(p);
        if (!last) preview.current?.points.appendItem(p);
      }
    }
  };
  const down = (e: PointerEvent<SVGSVGElement>) => {
    if (starting || current.current || e.button !== 0 || !e.isPrimary) return;
    const svg = e.currentTarget;
    const target = (e.target as Element).closest<SVGGElement>('[data-stroke]');
    if (tool === 'Select' && !target) return;
    svg.focus({ preventScroll: true });
    svg.setPointerCapture(e.pointerId);
    const box = svg.getBoundingClientRect();
    current.current = {
      id: e.pointerId,
      tool,
      box,
      origin: position(box, e),
      target,
      points: [],
      removed: new Set(),
    };
    setTool(tool);
    setDragging(true);
    move(e);
  };
  const finish = (e: PointerEvent<SVGSVGElement>) => {
    const gesture = current.current;
    if (!gesture || gesture.id !== e.pointerId) return;
    const { points, target, removed, origin } = gesture;
    const done = e.type === 'pointerup';
    if (done) move(e);
    current.current = null;
    setDragging(false);
    preview.current?.points.clear();
    target?.removeAttribute('transform');
    if (removed.size)
      for (const g of e.currentTarget.querySelectorAll<SVGGElement>('[data-stroke]'))
        g.style.visibility = '';
    if (!done) return;
    if (gesture.tool === 'Select' && target) {
      const [x, y] = position(gesture.box, e);
      const dx = x - origin[0],
        dy = y - origin[1];
      if (dx || dy)
        commit(
          strokes.map((s, i) =>
            i !== Number(target.dataset.stroke)
              ? s
              : { ...s, points: s.points.map(([a, b]) => [a + dx, b + dy]) },
          ),
        );
    } else if (removed.size) commit(strokes.filter((_, i) => !removed.has(i)));
    else if (points.length)
      commit([...strokes, { ink, marker: gesture.tool === 'Marker', points }]);
  };

  return (
    <section
      id="try"
      aria-label="Try the whiteboard"
      className={cn(styles.frame, 'scroll-mt-24 rounded-[1.6rem] p-1.5 sm:p-2')}
    >
      <div className="overflow-hidden rounded-[1.2rem] border bg-card">
        <div
          role="toolbar"
          aria-label="Sketch tools"
          inert={busy}
          className="flex flex-wrap items-center justify-center gap-x-3 border-b px-2 py-2 md:justify-between md:px-4 max-[360px]:gap-x-1 max-[360px]:[&_button]:size-8"
        >
          <div className="flex items-center gap-1">
            {tools.map(([name, Icon]) => (
              <button
                type="button"
                key={name}
                title={name === 'Select' ? 'Select and drag a stroke' : name}
                aria-label={name}
                aria-pressed={tool === name}
                className={action}
                disabled={!strokes.length && (name === 'Select' || name === 'Eraser')}
                onClick={() => setTool(name)}
              >
                <Icon />
              </button>
            ))}
          </div>
          <div className="flex items-center max-md:order-last max-md:w-full max-md:justify-center">
            {colors.map(([name, value]) => (
              <button
                key={name}
                type="button"
                aria-label={name}
                title={name}
                aria-pressed={ink === value && (tool === 'Pen' || tool === 'Marker')}
                className="group inline-grid size-9 cursor-pointer place-items-center rounded-full"
                onClick={() => {
                  setInks({ ...inks, [drawingTool]: value });
                  setTool(drawingTool);
                }}
              >
                <span
                  className="size-5 rounded-full shadow-[inset_0_-2px_1px_#0002] group-aria-pressed:outline-2 group-aria-pressed:outline-offset-2 dark:[filter:invert(93%)_hue-rotate(180deg)]"
                  style={{ background: value, outlineColor: value }}
                />
              </button>
            ))}
          </div>
          <div className="flex items-center">
            <button
              type="button"
              aria-label="Undo"
              title="Undo"
              className={action}
              disabled={!past.length}
              onClick={undo}
            >
              <Undo2 />
            </button>
            <button
              type="button"
              aria-label="Redo"
              title="Redo"
              className={action}
              disabled={!future.length}
              onClick={redo}
            >
              <Redo2 />
            </button>
            <button
              type="button"
              aria-label="Clear drawing"
              title="Clear drawing"
              className={action}
              disabled={!strokes.length}
              onClick={() => commit([])}
            >
              <Trash2 />
            </button>
          </div>
        </div>
        <div className="relative h-[clamp(13rem,35vw,22rem)] bg-[radial-gradient(var(--border)_1.2px,transparent_1.2px)] [background-size:20px_20px]">
          {!strokes.length && !dragging && <SketchHint />}
          <svg
            ref={bindSketchTouch}
            role="application"
            aria-label="Sketch pad. Draw with a mouse, finger or pen."
            tabIndex={-1}
            className="absolute inset-0 size-full touch-none select-none focus-visible:outline-2 focus-visible:-outline-offset-2"
            data-sketch-tool={tool}
            style={{
              cursor:
                tool === 'Pen' || tool === 'Marker' ? inkCursor(ink, tool === 'Marker') : undefined,
            }}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={finish}
            onPointerCancel={finish}
            onLostPointerCapture={finish}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
                e.preventDefault();
                if (e.shiftKey) redo();
                else undo();
              }
            }}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <svg aria-hidden="true" x="50%" y="50%" overflow="visible">
              {strokes.map((stroke, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: stateless SVG primitives
                <Stroke key={index} stroke={stroke} index={index} />
              ))}
              <polyline ref={preview} {...paint(ink, tool === 'Marker')} pointerEvents="none" />
            </svg>
          </svg>
        </div>
        <div className="flex min-h-14 items-center justify-between gap-2 border-t px-4 py-2 text-muted-foreground text-sm">
          <span aria-live="polite">
            {tool === 'Select'
              ? 'Drag a stroke to move it.'
              : tool === 'Eraser'
                ? 'Touch a stroke to erase it.'
                : strokes.length
                  ? 'Save this sketch to a board on this device.'
                  : 'Try the tools here. Your sketch is temporary.'}
          </span>
          {strokes.length > 0 && <StartButton size="sm" className="h-9 cursor-pointer" />}
        </div>
      </div>
    </section>
  );
}

// Reuse the finished lines while the active pointer adds samples.
const Stroke = memo(function Stroke({ stroke, index }: { stroke: SketchStroke; index: number }) {
  const { points, ink, marker } = stroke;
  const line = (points.length === 1 ? [points[0], points[0]] : points).join(' ');
  return (
    <g data-stroke={index}>
      <polyline {...paint(ink, marker)} points={line} />
      <polyline stroke="transparent" strokeWidth="18" points={line} />
    </g>
  );
});
