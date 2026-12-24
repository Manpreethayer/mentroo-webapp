'use client';

import { Eraser } from 'lucide-react';
import {
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  useRef,
  useState,
} from 'react';
import { cn } from '@/lib/utils';
import { HeroBoard } from './hero-board';
import { StartButton } from './start-button';

/** The board's inks, as in the app: ink (follows the theme), blue, red, green. */
const INKS = [
  { name: 'Ink', value: 'currentColor' },
  { name: 'Blue', value: '#1971c2' },
  { name: 'Red', value: '#e03131' },
  { name: 'Green', value: '#2f9e44' },
];

interface Stroke {
  color: string;
  points: [number, number][];
}

/** A smooth path through the points: quadratic curves between their midpoints. */
function pathOf(points: [number, number][]) {
  if (points.length === 0) return '';
  const [x0, y0] = points[0];
  if (points.length < 3) return `M${x0} ${y0} ${points.map(([x, y]) => `L${x} ${y}`).join(' ')}`;
  let d = `M${x0} ${y0}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i];
    const [nx, ny] = points[i + 1];
    d += ` Q${x} ${y} ${(x + nx) / 2} ${(y + ny) / 2}`;
  }
  const [lx, ly] = points[points.length - 1];
  return `${d} L${lx} ${ly}`;
}

/**
 * The hero board, and you can draw on it: with a mouse or a pen (a finger still scrolls the
 * page). Once something is drawn, a bar offers to carry on on a real board.
 */
export function DrawableHero() {
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [ink, setInk] = useState(INKS[0].value);
  const svg = useRef<SVGSVGElement>(null);
  const drawing = useRef(false);

  /** The pointer in the drawing's own coordinates (the 800×400 board). */
  const at = (e: ReactPointerEvent): [number, number] | null => {
    const m = svg.current?.getScreenCTM();
    if (!m) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return [Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10];
  };

  const down = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.pointerType === 'touch' || e.button !== 0) return;
    const p = at(e);
    if (!p) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = true;
    setStrokes((s) => [...s, { color: ink, points: [p] }]);
  };
  const move = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!drawing.current) return;
    const p = at(e);
    if (!p) return;
    setStrokes((s) => {
      const last = s[s.length - 1];
      return [...s.slice(0, -1), { ...last, points: [...last.points, p] }];
    });
  };
  const up = () => {
    drawing.current = false;
  };

  const drawn = strokes.length > 0;

  return (
    <HeroBoard>
      <svg
        ref={svg}
        viewBox="0 0 800 400"
        className="absolute inset-0 size-full text-foreground pointer-fine:cursor-crosshair"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        aria-label="Draw on the board with your mouse or pen"
        role="img"
      >
        {/* A nudge, in the board's handwriting, for anyone with a mouse or pen. */}
        <g
          className={cn(
            'hidden text-muted-foreground transition-opacity duration-300 pointer-fine:block',
            drawn && 'opacity-0',
          )}
        >
          <text
            className="appear font-hand"
            style={{ '--d': '5.2s' } as CSSProperties}
            x="285"
            y="236"
            fontSize="20"
            fill="currentColor"
          >
            go on, draw here
          </text>
          <path
            className="draw"
            style={{ '--d': '5.5s' } as CSSProperties}
            pathLength={1}
            strokeDasharray="1"
            stroke="currentColor"
            strokeWidth={2}
            d="M380 246 C372 270 378 292 398 306 M386 304 L399 307 L397 294"
          />
        </g>
        {strokes.map((s, i) => (
          <path
            // biome-ignore lint/suspicious/noArrayIndexKey: strokes are only ever appended or cleared
            key={i}
            d={pathOf(s.points)}
            stroke={s.color}
            strokeWidth={3}
          />
        ))}
      </svg>

      {drawn && (
        <div className="-translate-x-1/2 absolute top-3 left-1/2 flex items-center gap-1 rounded-xl border bg-card p-1 shadow-lg">
          {INKS.map((c) => (
            <button
              key={c.name}
              type="button"
              aria-label={c.name}
              aria-pressed={ink === c.value}
              onClick={() => setInk(c.value)}
              className={cn(
                'inline-flex size-7 items-center justify-center rounded-md transition-colors hover:bg-muted',
                ink === c.value && 'bg-secondary',
              )}
            >
              <span
                className="size-3.5 rounded-full text-foreground ring-1 ring-black/10"
                style={{ background: c.value }}
              />
            </button>
          ))}
          <button
            type="button"
            aria-label="Clear your drawing"
            onClick={() => setStrokes([])}
            className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <Eraser className="size-3.5" />
          </button>
          <span className="mx-1 h-5 w-px bg-border" />
          <StartButton size="sm">Continue on a real board</StartButton>
        </div>
      )}
    </HeroBoard>
  );
}
