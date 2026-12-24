import { FEATURES } from '@mentroo/shared/constants';
import {
  ArrowRight,
  Circle,
  CloudCheck,
  Eraser,
  Image as ImageIcon,
  Menu,
  Mic,
  MousePointer2,
  Pencil,
  Presentation,
  Square,
  Type,
  Video,
} from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { cn } from '@/lib/utils';

const d = (s: number) => ({ '--d': `${s}s` }) as CSSProperties;

const TOOLS = [MousePointer2, Square, Circle, ArrowRight, Pencil, Type, ImageIcon, Eraser];

// Collaborator colours, from the same formula as the app (pastel, dark text on top).
const PRIYA = 'hsl(330, 100%, 83%)';
const SAM = 'hsl(170, 100%, 83%)';

/**
 * The product, drawn: a board mid-session. Strokes draw themselves, Priya's cursor wanders,
 * the laser circles "Launch", the call sits in the corner and the session is recording.
 * Pure SVG and CSS (no Excalidraw on the landing page), and still under reduced motion.
 */
export function HeroBoard({ className, children }: { className?: string; children?: ReactNode }) {
  return (
    <div
      className={cn(
        'relative overflow-hidden rounded-2xl border bg-card shadow-2xl shadow-primary/10 ring-1 ring-black/5',
        className,
      )}
    >
      {/* Top bar, as in the app. */}
      <div className="flex items-center justify-between gap-3 border-b bg-background/60 px-3 py-2">
        <span className="inline-flex size-8 items-center justify-center rounded-lg bg-muted text-muted-foreground">
          <Menu className="size-4" />
        </span>
        <div className="hidden items-center gap-0.5 rounded-xl border bg-card p-1 shadow-xs sm:flex">
          {TOOLS.map((Icon, i) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list of icons
              key={i}
              className={cn(
                'inline-flex size-7 items-center justify-center rounded-md text-muted-foreground',
                i === 4 && 'bg-secondary text-secondary-foreground',
              )}
            >
              <Icon className="size-3.5" />
            </span>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          <span className="hidden items-center gap-1.5 rounded-lg border bg-card px-2 py-1.5 text-muted-foreground text-xs md:inline-flex">
            <CloudCheck className="size-3.5 text-cloud" /> Saved
          </span>
          <span className="flex -space-x-1.5">
            {[
              ['M', 'hsl(250, 100%, 83%)'],
              ['P', PRIYA],
              ['S', SAM],
            ].map(([l, c]) => (
              <span
                key={l}
                className="inline-flex size-6 items-center justify-center rounded-full font-medium text-[10px] text-neutral-900 ring-2 ring-card"
                style={{ background: c }}
              >
                {l}
              </span>
            ))}
          </span>
          <span className="hidden items-center gap-1 rounded-lg border bg-card px-2 py-1.5 text-xs md:inline-flex">
            <Presentation className="size-3.5" /> Present
          </span>
          {FEATURES.recordings ? (
            <span className="inline-flex items-center gap-1.5 rounded-lg border bg-card px-2 py-1.5 font-medium text-xs tabular-nums">
              <span className="relative flex size-2">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-destructive opacity-60" />
                <span className="relative inline-flex size-2 rounded-full bg-destructive" />
              </span>
              12:04
            </span>
          ) : (
            <span className="rounded-lg bg-primary px-3 py-1.5 font-medium text-primary-foreground text-xs">
              Share
            </span>
          )}
        </div>
      </div>

      {/* The canvas. */}
      <div className="relative aspect-[16/9] bg-[radial-gradient(var(--border)_1.2px,transparent_1.2px)] [background-size:20px_20px] sm:aspect-[16/8]">
        <svg
          viewBox="0 0 800 400"
          className="absolute inset-0 size-full text-foreground"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
          role="img"
          aria-label="A Mentroo board in use: a hand-drawn plan from Idea to Launch, a collaborator's cursor and laser pointer."
        >
          {/* Idea */}
          <path
            className="draw"
            style={d(0.2)}
            pathLength={1}
            stroke="currentColor"
            strokeWidth={2.5}
            d="M82 92 C120 88 190 91 228 93 C231 112 230 140 229 158 C190 161 122 160 84 157 C80 136 81 112 82 92 Z"
          />
          <text
            className="appear font-hand"
            style={d(0.9)}
            x="155"
            y="134"
            textAnchor="middle"
            fontSize="26"
            fill="currentColor"
          >
            Idea
          </text>
          {/* → Plan */}
          <path
            className="draw"
            style={d(1)}
            pathLength={1}
            stroke="currentColor"
            strokeWidth={2.5}
            d="M236 125 C265 121 293 124 318 126 M305 115 L319 126 L304 137"
          />
          <path
            className="draw"
            style={d(1.3)}
            pathLength={1}
            stroke="currentColor"
            strokeWidth={2.5}
            d="M330 90 C370 86 440 89 478 92 C481 112 480 140 479 158 C440 161 372 160 332 157 C328 136 329 110 330 90 Z"
          />
          <text
            className="appear font-hand"
            style={d(2)}
            x="404"
            y="134"
            textAnchor="middle"
            fontSize="26"
            fill="currentColor"
          >
            Plan
          </text>
          {/* Priya has "Plan" selected. */}
          <rect
            className="appear"
            style={{ ...d(3), stroke: PRIYA }}
            x="320"
            y="80"
            width="170"
            height="88"
            rx="6"
            strokeWidth="2"
            strokeDasharray="6 5"
          />
          {/* → Launch */}
          <path
            className="draw"
            style={d(2.1)}
            pathLength={1}
            stroke="currentColor"
            strokeWidth={2.5}
            d="M486 125 C516 122 545 124 568 126 M555 115 L569 126 L554 137"
          />
          <path
            className="draw-fill"
            style={d(2.4)}
            pathLength={1}
            stroke="currentColor"
            strokeWidth={2.5}
            fill="var(--highlight)"
            d="M580 124 C580 96 620 82 660 83 C702 84 732 102 731 126 C730 152 698 166 658 165 C616 164 580 150 580 124 Z"
          />
          <text
            className="appear font-hand"
            style={d(3)}
            x="656"
            y="134"
            textAnchor="middle"
            fontSize="26"
            fill="#1f1f1f"
          >
            Launch!
          </text>
          {/* A quick chart under "Idea". */}
          <path
            className="draw"
            style={d(3.2)}
            pathLength={1}
            stroke="currentColor"
            strokeWidth={2.5}
            d="M96 220 L94 330 L300 332"
          />
          <path
            className="draw"
            style={d(3.6)}
            pathLength={1}
            // A drawing on the board, so one of the board's inks (blue), not a Mentroo colour.
            stroke="#1971c2"
            strokeWidth={14}
            d="M135 328 L135 296 M185 328 L185 268 M235 328 L235 236"
          />
          <text
            className="appear font-hand"
            style={d(4)}
            x="108"
            y="212"
            fontSize="20"
            fill="currentColor"
            opacity="0.75"
          >
            sign-ups / week
          </text>
          {/* A note. */}
          <path
            className="draw-fill"
            style={d(4.2)}
            pathLength={1}
            stroke="color-mix(in oklch, var(--highlight) 80%, black)"
            strokeWidth={2}
            fill="color-mix(in oklch, var(--highlight) 55%, white)"
            d="M470 230 C530 228 600 229 652 231 C654 262 653 300 651 326 C600 328 530 327 472 325 C469 296 469 260 470 230 Z"
          />
          <text className="appear font-hand" style={d(4.8)} fontSize="20" fill="#1f1f1f">
            <tspan x="486" y="266">
              Ask Sam about
            </tspan>
            <tspan x="486" y="294">
              pricing?
            </tspan>
          </text>
          {/* The laser, around "Launch!". */}
          <path
            className="laser"
            pathLength={1}
            stroke="#ff3b3b"
            strokeWidth={4}
            style={{ filter: 'drop-shadow(0 0 4px #ff3b3b)' }}
            d="M600 100 C630 70 712 72 742 112 C760 150 700 184 640 176 C590 168 570 140 588 116"
          />
          {/* Priya's cursor. */}
          <g className="wander">
            <path
              d="M0 0 L0 18 L5 13 L9 22 L12 21 L8 12 L15 12 Z"
              fill={PRIYA}
              stroke="#1f1f1f"
              strokeWidth="1.2"
            />
            <rect x="14" y="18" width="46" height="20" rx="6" fill={PRIYA} />
            <text x="37" y="32" textAnchor="middle" fontSize="11" fill="#1f1f1f">
              Priya
            </text>
          </g>
        </svg>

        {/* The call, as in the app. */}
        {FEATURES.audioCalls && (
          <>
            <div className="absolute right-3 bottom-3 hidden flex-col gap-2 sm:flex">
              <CallTile name="Sam" color={SAM} talking />
              <CallTile name="You" color="hsl(250, 100%, 83%)" />
            </div>
            <div className="absolute bottom-3 left-3 hidden items-center gap-1 rounded-xl border bg-card p-1 shadow-sm sm:flex">
              <span className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground">
                <Mic className="size-3.5" />
              </span>
              {FEATURES.videoCalls && (
                <span className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground">
                  <Video className="size-3.5" />
                </span>
              )}
              <span className="px-1.5 text-muted-foreground text-xs">100%</span>
            </div>
          </>
        )}
        {children}
      </div>
    </div>
  );
}

function CallTile({ name, color, talking }: { name: string; color: string; talking?: boolean }) {
  return (
    <div
      className={cn(
        'relative flex h-20 w-32 items-center justify-center overflow-hidden rounded-xl bg-zinc-800 shadow-md',
        talking && 'talking ring-2 ring-brand',
      )}
    >
      <span
        className="inline-flex size-10 items-center justify-center rounded-full font-semibold text-neutral-900 text-sm"
        style={{ background: color }}
      >
        {name[0]}
      </span>
      <span className="absolute bottom-1 left-1 rounded bg-black/55 px-1.5 py-0.5 text-[10px] text-white">
        {name}
      </span>
    </div>
  );
}
