import {
  ChevronLeft,
  ChevronRight,
  CloudUpload,
  Copy,
  Crown,
  Eye,
  FileText,
  HardDrive,
  Link2,
  Mic,
  MicOff,
  PenLine,
  PhoneOff,
  Play,
  Presentation,
  RotateCcw,
  StickyNote,
  Video,
  WifiOff,
} from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { env } from '@/lib/env';
import { cn } from '@/lib/utils';

const d = (s: number) => ({ '--d': `${s}s` }) as CSSProperties;

/** A soft panel the small product scenes sit on. */
export function Stage({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'relative flex items-center justify-center overflow-hidden rounded-2xl border bg-[radial-gradient(var(--border)_1.2px,transparent_1.2px)] bg-muted/40 px-4 py-10 [background-size:18px_18px] sm:aspect-[4/3] sm:p-6',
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
                p.talking && 'talking ring-2 ring-brand',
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
          <span className="font-medium">Recording</span>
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
                className={cn('wave w-1.5 rounded-full', i < 13 ? 'bg-brand' : 'bg-border')}
                style={{ height: `${h + 4}px`, ...d((i % 6) * 0.15) }}
              />
            ))}
          </div>
          <div className="flex items-center gap-2 text-xs tabular-nums">
            <span className="inline-flex size-7 items-center justify-center rounded-full bg-primary text-primary-foreground">
              <Play className="size-3.5 fill-current" />
            </span>
            <span className="relative h-1.5 flex-1 rounded-full bg-border">
              <span className="absolute inset-y-0 left-0 w-[54%] rounded-full bg-brand" />
              <span className="-translate-y-1/2 absolute top-1/2 left-[54%] size-3 rounded-full border-2 border-brand bg-card" />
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
                i === 1 && 'ring-2 ring-brand',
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
          <Presentation className="size-3.5 text-brand" /> 12 people are following your view
        </p>
      </div>
    </Stage>
  );
}

/** Joining: a link, a name, done. */
export function JoinVisual({ bare }: { bare?: boolean }) {
  const scene = (
    <div className="w-full max-w-xs space-y-3">
      <div className="flex items-center gap-2 rounded-full border bg-card px-3 py-2 text-xs shadow-sm">
        <Link2 className="size-3.5 shrink-0 text-brand" />
        <span className="truncate text-muted-foreground">{new URL(env.appUrl).host}/b/…</span>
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
  );
  return bare ? scene : <Stage>{scene}</Stage>;
}

const MEERA = 'hsl(250, 100%, 83%)';
const SAM = 'hsl(170, 100%, 83%)';

/** One line of text on the mock PDF page; `mark` lays a highlighter stroke over it. */
function Line({ w, mark, delay }: { w: string; mark?: string; delay?: number }) {
  return (
    <span className="relative block h-1.5" style={{ width: w }}>
      {mark && (
        <span
          className={cn('highlight-in -inset-x-1 -inset-y-[3px] absolute rounded-[3px]', mark)}
          style={d(delay ?? 0)}
        />
      )}
      <span className="relative block h-full rounded-full bg-muted-foreground/30" />
    </span>
  );
}

/** Reading together: one page for everyone, shared highlights, a private note, Follow. */
export function ReadVisual() {
  return (
    <Stage>
      <div className="relative w-full max-w-sm">
        <div className="overflow-hidden rounded-xl border bg-card shadow-lg">
          <div className="flex items-center justify-between gap-2 border-b px-3 py-2 text-xs">
            <span className="flex min-w-0 items-center gap-1.5 font-medium">
              <FileText className="size-3.5 shrink-0 text-sky-600 dark:text-sky-300" />
              <span className="truncate">Cell biology.pdf</span>
            </span>
            <span className="flex items-center gap-2">
              <span className="flex -space-x-1.5">
                {[
                  ['M', MEERA],
                  ['S', SAM],
                ].map(([l, c]) => (
                  <span
                    key={l}
                    className="inline-flex size-5 items-center justify-center rounded-full font-medium text-[9px] text-neutral-900 ring-2 ring-card"
                    style={{ background: c }}
                  >
                    {l}
                  </span>
                ))}
              </span>
              <span className="text-muted-foreground tabular-nums">42 / 310</span>
            </span>
          </div>
          <div className="relative bg-muted/40 p-3">
            <div className="space-y-2.5 rounded-md border bg-background px-5 py-4 shadow-xs">
              <span className="mb-3.5 block h-2.5 w-2/5 rounded-full bg-foreground/70" />
              <Line w="100%" />
              <Line w="94%" />
              <Line w="97%" mark="bg-yellow-300/70 dark:bg-yellow-300/40" delay={0.4} />
              <Line w="62%" mark="bg-yellow-300/70 dark:bg-yellow-300/40" delay={0.9} />
              <span className="block h-1" />
              <Line w="98%" />
              <Line w="91%" mark="bg-sky-300/60 dark:bg-sky-400/40" delay={1.6} />
              <Line w="96%" />
              <Line w="48%" />
            </div>
            {/* Sam's cursor, by the passage Meera highlighted. */}
            <span className="wander-small pointer-events-none absolute top-[58%] left-[62%] flex items-start">
              <svg viewBox="0 0 16 16" className="size-4 drop-shadow" aria-hidden="true">
                <path d="M2 1l11 6-5 1.5L6 14z" fill={SAM} stroke="#15181e" strokeWidth="1" />
              </svg>
              <span
                className="mt-3 rounded px-1.5 py-0.5 font-medium text-[10px] text-neutral-900"
                style={{ background: SAM }}
              >
                Sam
              </span>
            </span>
          </div>
          <div className="flex items-center justify-center gap-1.5 border-t px-3 py-2 text-muted-foreground text-xs">
            <Eye className="size-3.5 text-brand" /> Following Meera
          </div>
        </div>
        {/* A private note in the margin. */}
        <div
          className="appear absolute top-16 right-1 sm:-right-8 w-36 rotate-2 rounded-lg border bg-card p-2.5 text-[11px] shadow-lg"
          style={d(2.2)}
        >
          <span className="mb-1 flex items-center gap-1 font-medium text-muted-foreground">
            <StickyNote className="size-3 text-highlight" /> Your note
          </span>
          This comes up in the exam.
        </div>
      </div>
    </Stage>
  );
}

/** Offline: what's on this device still opens with no connection. */
export function OfflineVisual() {
  const items = [
    { icon: PenLine, tag: 'Board', title: 'Lesson plan', meta: 'Edited just now', pdf: false },
    { icon: FileText, tag: 'PDF', title: 'Organic chemistry.pdf', meta: 'Page 18', pdf: true },
    { icon: PenLine, tag: 'Board', title: 'Week 3 recap', meta: 'Yesterday', pdf: false },
  ];
  return (
    <div className="w-full max-w-xs overflow-hidden rounded-xl border bg-card shadow-lg">
      <div className="flex items-center justify-between border-b px-3 py-2 text-xs">
        <span className="font-medium">On this device</span>
        <span className="inline-flex items-center gap-1 rounded-full bg-warning px-2 py-0.5 font-medium text-warning-foreground">
          <WifiOff className="size-3" /> Offline
        </span>
      </div>
      <ul className="divide-y">
        {items.map(({ icon: Icon, tag, title, meta, pdf }, i) => (
          <li
            key={title}
            className="appear flex items-center gap-2.5 px-3 py-2"
            style={d(0.2 + i * 0.15)}
          >
            <span
              className={cn(
                'inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 font-medium text-[10px]',
                pdf ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300' : 'bg-brand/15 text-brand',
              )}
            >
              <Icon className="size-3" />
              {tag}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium text-xs">{title}</span>
              <span className="block text-[10px] text-muted-foreground">{meta}</span>
            </span>
            <HardDrive className="size-3.5 shrink-0 text-muted-foreground" />
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-1.5 border-t bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground">
        <CloudUpload className="size-3.5" /> Sign in to sync them everywhere
      </div>
    </div>
  );
}

/** A flashcard made from a highlight, turning over to show the answer. */
export function FlashcardVisual() {
  return (
    <div className="w-full max-w-[17rem] space-y-3">
      <div className="[perspective:900px]">
        <div className="flip relative h-32">
          <div className="absolute inset-0 flex flex-col justify-between rounded-xl border bg-card p-4 shadow-lg [backface-visibility:hidden]">
            <span className="text-[10px] text-muted-foreground uppercase tracking-wider">
              Question · page 42
            </span>
            <span className="font-medium text-sm">What does the mitochondrion make?</span>
            <span className="text-[10px] text-muted-foreground">Tap to see the answer</span>
          </div>
          <div className="absolute inset-0 flex flex-col justify-between rounded-xl border bg-card p-4 shadow-lg [backface-visibility:hidden] [transform:rotateY(180deg)]">
            <span className="text-[10px] text-muted-foreground uppercase tracking-wider">
              Answer · from your highlight
            </span>
            <span className="text-sm">
              <span className="rounded bg-yellow-300/70 px-0.5 dark:bg-yellow-300/40">
                ATP, the energy the cell runs on.
              </span>
            </span>
            <span className="text-[10px] text-muted-foreground">How well did you know it?</span>
          </div>
        </div>
      </div>
      <div className="grid grid-cols-4 gap-1 text-center text-[11px]">
        {['Again', 'Hard', 'Good', 'Easy'].map((g) => (
          <span
            key={g}
            className={cn(
              'rounded-md border bg-card py-1',
              g === 'Again' && 'text-destructive',
              g === 'Good' && 'border-brand/50 bg-secondary font-medium text-secondary-foreground',
            )}
          >
            {g}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Sharing: the invite link, draw or watch, and a reset for old copies of the link. */
export function ShareVisual() {
  return (
    <div className="w-full max-w-xs space-y-3 rounded-xl border bg-card p-4 shadow-lg">
      <p className="font-medium text-sm">Share this board</p>
      <div className="flex items-center gap-2 rounded-md border bg-background py-1 pr-1 pl-2.5 text-xs">
        <Link2 className="size-3.5 shrink-0 text-brand" />
        <span className="truncate text-muted-foreground">{new URL(env.appUrl).host}/b/…</span>
        <span className="ml-auto inline-flex shrink-0 items-center gap-1 rounded bg-primary px-2 py-1 font-medium text-primary-foreground">
          <Copy className="size-3" /> Copy
        </span>
      </div>
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-muted-foreground">People with the link can</span>
        <span className="flex rounded-md border bg-muted p-0.5">
          <span className="rounded px-2 py-0.5 text-muted-foreground">Draw</span>
          <span className="rounded bg-card px-2 py-0.5 font-medium shadow-xs">Watch</span>
        </span>
      </div>
      <div className="flex items-center gap-1.5 border-t pt-3 text-muted-foreground text-xs">
        <RotateCcw className="size-3.5" /> Reset link
        <span className="ml-auto">Old links stop working</span>
      </div>
    </div>
  );
}
