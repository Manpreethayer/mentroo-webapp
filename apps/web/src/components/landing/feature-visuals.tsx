import {
  ChevronLeft,
  ChevronRight,
  Crown,
  Link2,
  Mic,
  MicOff,
  PhoneOff,
  Play,
  Presentation,
  Video,
} from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { cn } from '@/lib/utils';

const d = (s: number) => ({ '--d': `${s}s` }) as CSSProperties;

/** A soft panel the small product scenes sit on. */
export function Stage({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'relative flex aspect-[4/3] items-center justify-center overflow-hidden rounded-2xl border bg-[radial-gradient(var(--border)_1.2px,transparent_1.2px)] bg-muted/40 p-6 [background-size:18px_18px]',
        className,
      )}
    >
      {children}
    </div>
  );
}

const PEOPLE = [
  { name: 'Meera', color: 'hsl(250, 100%, 83%)', host: true, talking: true },
  { name: 'Sam', color: 'hsl(170, 100%, 83%)' },
  { name: 'Priya', color: 'hsl(330, 100%, 83%)', muted: true },
  { name: 'Leo', color: 'hsl(40, 100%, 83%)' },
];

/** The call: everyone's tile, who's talking, who's muted, the host's crown. */
export function CallVisual() {
  return (
    <Stage>
      <div className="w-full max-w-xs space-y-3">
        <div className="grid grid-cols-2 gap-2">
          {PEOPLE.map((p) => (
            <div
              key={p.name}
              className={cn(
                'relative flex aspect-video items-center justify-center rounded-xl bg-zinc-800 shadow-md',
                p.talking && 'talking ring-2 ring-success',
              )}
            >
              <span
                className="inline-flex size-10 items-center justify-center rounded-full font-semibold text-neutral-900"
                style={{ background: p.color }}
              >
                {p.name[0]}
              </span>
              <span className="absolute bottom-1 left-1 inline-flex items-center gap-1 rounded bg-black/55 px-1.5 py-0.5 text-[10px] text-white">
                {p.muted && <MicOff className="size-2.5" />}
                {p.name}
                {p.host && <Crown className="size-2.5 text-highlight" />}
              </span>
            </div>
          ))}
        </div>
        <div className="mx-auto flex w-fit items-center gap-1 rounded-xl border bg-card p-1 shadow-sm">
          {[Mic, Video].map((Icon, i) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: two fixed icons
              key={i}
              className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground"
            >
              <Icon className="size-4" />
            </span>
          ))}
          <span className="inline-flex size-8 items-center justify-center rounded-lg bg-destructive text-white">
            <PhoneOff className="size-4" />
          </span>
        </div>
      </div>
    </Stage>
  );
}

const BARS = [
  6, 10, 14, 9, 16, 12, 7, 13, 18, 11, 8, 15, 10, 6, 12, 17, 9, 14, 8, 11, 16, 7, 12, 9,
];

/** Replay: the board mid-way through, with the voice track and a scrubber. */
export function ReplayVisual() {
  return (
    <Stage>
      <div className="w-full max-w-sm overflow-hidden rounded-xl border bg-card shadow-lg">
        <div className="flex items-center justify-between border-b px-3 py-2 text-xs">
          <span className="font-medium">Session replay</span>
          <span className="text-muted-foreground">Tue, 14:00</span>
        </div>
        <svg
          viewBox="0 0 320 130"
          className="w-full text-foreground"
          fill="none"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path
            stroke="currentColor"
            strokeWidth="2.2"
            d="M30 40 C70 37 110 38 128 40 C130 60 129 80 128 96 C100 98 60 97 32 95 C29 76 29 56 30 40 Z"
          />
          <text
            className="font-hand"
            x="79"
            y="74"
            textAnchor="middle"
            fontSize="18"
            fill="currentColor"
          >
            Draft
          </text>
          <path
            stroke="currentColor"
            strokeWidth="2.2"
            d="M136 68 C160 66 180 67 196 68 M186 60 L197 68 L186 76"
          />
          <path
            className="draw"
            style={d(0.3)}
            pathLength={1}
            stroke="currentColor"
            strokeWidth="2.2"
            strokeDasharray="1"
            d="M206 40 C240 37 270 38 292 40 C294 60 293 80 292 96 C262 98 232 97 208 95 C205 76 205 56 206 40 Z"
          />
        </svg>
        <div className="space-y-2 border-t px-3 py-3">
          <div className="flex h-6 items-end gap-[3px]">
            {BARS.map((h, i) => (
              <span
                // biome-ignore lint/suspicious/noArrayIndexKey: a fixed waveform
                key={i}
                className={cn('wave w-1.5 rounded-full', i < 13 ? 'bg-primary' : 'bg-border')}
                style={{ height: `${h + 4}px`, ...d((i % 6) * 0.15) }}
              />
            ))}
          </div>
          <div className="flex items-center gap-2 text-xs tabular-nums">
            <span className="inline-flex size-7 items-center justify-center rounded-full bg-primary text-primary-foreground">
              <Play className="size-3.5 fill-current" />
            </span>
            <span className="relative h-1.5 flex-1 rounded-full bg-border">
              <span className="absolute inset-y-0 left-0 w-[54%] rounded-full bg-primary" />
              <span className="-translate-y-1/2 absolute top-1/2 left-[54%] size-3 rounded-full border-2 border-primary bg-card" />
            </span>
            <span className="text-muted-foreground">26:11 / 48:30</span>
          </div>
        </div>
      </div>
    </Stage>
  );
}

/** Present mode: frames as slides, everyone following. */
export function PresentVisual() {
  return (
    <Stage>
      <div className="w-full max-w-sm space-y-3">
        <div className="grid grid-cols-3 gap-2">
          {['Goals', 'Roadmap', 'Next steps'].map((t, i) => (
            <div
              key={t}
              className={cn(
                'flex aspect-video items-center justify-center rounded-lg border bg-card text-sm shadow-sm',
                i === 1 && 'ring-2 ring-primary',
              )}
            >
              <span className="font-hand">{t}</span>
            </div>
          ))}
        </div>
        <div className="mx-auto flex w-fit items-center gap-1 rounded-xl border bg-card px-1.5 py-1 text-sm shadow-lg">
          <span className="flex items-center gap-2 px-2 font-medium">
            <span className="size-2 animate-pulse rounded-full bg-destructive" /> Presenting
          </span>
          <span className="inline-flex size-7 items-center justify-center text-muted-foreground">
            <ChevronLeft className="size-4" />
          </span>
          <span className="tabular-nums">2 / 3</span>
          <span className="inline-flex size-7 items-center justify-center text-muted-foreground">
            <ChevronRight className="size-4" />
          </span>
        </div>
        <p className="flex items-center justify-center gap-1.5 text-muted-foreground text-xs">
          <Presentation className="size-3.5 text-primary" /> 12 people are following your view
        </p>
      </div>
    </Stage>
  );
}

/** Joining: a link, a name, done. */
export function JoinVisual() {
  return (
    <Stage>
      <div className="w-full max-w-xs space-y-3">
        <div className="flex items-center gap-2 rounded-full border bg-card px-3 py-2 text-xs shadow-sm">
          <Link2 className="size-3.5 shrink-0 text-primary" />
          <span className="truncate text-muted-foreground">Invite link · /b/7f3a9c…</span>
          <span className="ml-auto shrink-0 rounded-full bg-secondary px-2 py-0.5 font-medium text-secondary-foreground">
            Copied
          </span>
        </div>
        <div className="space-y-3 rounded-xl border bg-card p-4 shadow-lg">
          <p className="font-medium text-sm">Join Meera’s board</p>
          <div className="rounded-md border bg-background px-3 py-2 text-sm">
            Sam
            <span className="ml-px inline-block h-4 w-px translate-y-0.5 animate-pulse bg-foreground" />
          </div>
          <div className="rounded-md bg-primary px-3 py-2 text-center font-medium text-primary-foreground text-sm">
            Join board
          </div>
          <p className="text-center text-muted-foreground text-xs">No account. No app.</p>
        </div>
      </div>
    </Stage>
  );
}
