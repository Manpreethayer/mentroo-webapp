'use client';

import { FEATURES, truncateText } from '@mentroo/shared/constants';
import {
  Crown,
  EyeOff,
  GripVertical,
  type LucideIcon,
  Mic,
  MicOff,
  PhoneOff,
  UserRound,
  UsersRound,
  Video,
  VideoOff,
  Volume2,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { type BoardCall, type CallState, MAX_REMOTE_VIDEOS, type Participant } from '@/lib/call';
import { cn } from '@/lib/utils';
import { DeviceMenu } from './device-menu';

/** Your own entry among the participants. */
const ME = 'me';

function useCall(call: BoardCall): CallState {
  return useSyncExternalStore(
    (fn) => call.subscribe(fn),
    () => call.snapshot,
    () => call.snapshot,
  );
}

/* ---------------------------------------------------------------- view and place */

type View = 'speaker' | 'everyone' | 'hidden';
const VIEWS: { value: View; label: string; icon: LucideIcon }[] = [
  { value: 'speaker', label: 'Speaker', icon: UserRound },
  { value: 'everyone', label: 'Everyone', icon: UsersRound },
  {
    value: 'hidden',
    label: FEATURES.videoCalls ? 'Hide video' : 'Hide participants',
    icon: EyeOff,
  },
];

type Corner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
const CORNERS: { value: Corner; label: string }[] = [
  { value: 'top-left', label: 'Top left' },
  { value: 'top-right', label: 'Top right' },
  { value: 'bottom-left', label: 'Bottom left' },
  { value: 'bottom-right', label: 'Bottom right' },
];

/** A choice from a fixed list, remembered in this browser. */
function useRemembered<T extends string>(
  key: string,
  options: readonly { value: T }[],
  fallback: () => T,
) {
  const [value, setValue] = useState<T>(
    () => options.find((o) => o.value === localStorage.getItem(key))?.value ?? fallback(),
  );
  const change = (next: T) => {
    setValue(next);
    localStorage.setItem(key, next);
  };
  return [value, change] as const;
}

const onPhone = () => window.matchMedia('(max-width: 729px)').matches;

/**
 * Where a corner is on the board, clear of everything else there: the top row, the style drawer
 * (--drawer-w) and Library (--sidebar-w) at the sides, and the drawing dock below. The panel
 * only rises above the dock if it would otherwise touch it: the clamp's middle value is hugely
 * negative when there's room and hugely positive when there isn't, so it picks an end.
 */
function placeAt(corner: Corner): React.CSSProperties {
  const left = corner.endsWith('left');
  const inset = left ? 'var(--drawer-w, 0px)' : 'var(--sidebar-w, 0px)';
  const side = { [left ? 'left' : 'right']: `calc(0.75rem + ${inset})` };
  if (corner.startsWith('top')) return { ...side, top: 'var(--call-top)' };
  const room = left ? 'var(--dock-left, 0px)' : 'var(--dock-right, 0px)';
  // Bottom left also has the zoom and undo buttons.
  const lowest = left ? '4.25rem' : '1rem';
  return {
    ...side,
    bottom: `max(var(--present-lift, 0px), clamp(${lowest}, calc((var(--panel-w, 14rem) + 1.5rem + ${inset} - ${room}) * 1000), calc(var(--dock-top, 5rem) + 0.75rem)))`,
  };
}

/* ---------------------------------------------------------------- the panel */

/**
 * The call beside the board. Each person picks how much of it they see (whoever is talking,
 * everyone, or no video) and which corner it sits in; nobody else's screen changes. While
 * someone presents it shrinks to the speaker, unless you choose otherwise.
 */
export function CallDock({
  call,
  recording,
  presenting,
  compact = false,
  onLeave,
}: {
  call: BoardCall;
  recording: boolean;
  presenting: boolean;
  /** After you press Leave call. */
  onLeave?: () => void;
  /** Something covers the board on a small screen (the reader): Join call shrinks to an icon. */
  compact?: boolean;
}) {
  const s = useCall(call);
  const inCall = s.status === 'joined' || s.status === 'reconnecting';

  // A device that was unplugged and replaced, or a camera that couldn't start: say so once.
  useEffect(() => {
    if (!s.notice) return;
    toast.message(s.notice);
    call.clearNotice();
  }, [s.notice, call]);

  const [chosen, setChosen] = useRemembered<View>('mentroo:call-view', VIEWS, () =>
    onPhone() ? 'speaker' : 'everyone',
  );
  const [corner, setCorner] = useRemembered<Corner>('mentroo:call-corner', CORNERS, () =>
    onPhone() ? 'top-right' : 'bottom-right',
  );
  /** A view picked during this presentation wins over the automatic one. */
  const [picked, setPicked] = useState(false);
  useEffect(() => {
    if (!presenting) setPicked(false);
  }, [presenting]);
  const view = presenting && !picked && chosen === 'everyone' ? 'speaker' : chosen;

  // Who's talking, and whose tile the speaker view shows: it stays put until they stop.
  const [talking, setTalking] = useState<ReadonlySet<string>>(new Set());
  const [speaker, setSpeaker] = useState<string | null>(null);
  const onTalking = useCallback((id: string, on: boolean) => {
    setTalking((all) => {
      if (all.has(id) === on) return all;
      const next = new Set(all);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);
  useEffect(() => {
    setSpeaker((now) => {
      if (now && talking.has(now)) return now;
      return [...talking].find((id) => id !== ME) ?? now;
    });
  }, [talking]);

  // Receive only the video this view shows. Speaker keeps a few, so the next person to talk is
  // usually there already.
  useEffect(() => {
    if (view === 'everyone') call.watch(MAX_REMOTE_VIDEOS);
    else call.watch(view === 'speaker' ? 3 : 0, speaker);
  }, [call, view, speaker]);

  const panel = useRef<HTMLDivElement>(null);
  const drag = useDragToCorner(panel, setCorner);
  // placeAt needs the panel's width to know whether it would touch the dock.
  useEffect(() => {
    const el = panel.current;
    if (!el) return;
    const ro = new ResizeObserver(() =>
      el.style.setProperty('--panel-w', `${Math.ceil(el.offsetWidth)}px`),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const me: Participant | null = s.local && {
    id: ME,
    userId: ME,
    name: 'You',
    color: 'var(--brand-fill)',
    owner: false,
    stream: s.local,
    hasVideo: s.camOn,
    hasAudio: s.micOn,
  };
  const everyone = me ? [...s.remotes, me] : s.remotes;
  const shown =
    view === 'hidden'
      ? []
      : view === 'everyone'
        ? everyone
        : [
            s.remotes.find((p) => p.id === speaker) ??
              s.remotes.find((p) => p.owner) ??
              everyone[0],
          ].filter((p) => p !== undefined);
  const names = s.remotes.filter((p) => talking.has(p.id)).map((p) => p.name);
  const ViewIcon = VIEWS.find((v) => v.value === view)?.icon ?? UsersRound;

  return (
    <div
      ref={panel}
      style={inCall ? placeAt(corner) : undefined}
      className={cn(
        // Above the reader, when it covers the board.
        'pointer-events-none absolute z-40 flex flex-col gap-2 transition-[left,right]',
        inCall
          ? [
              '[--call-top:7rem] min-[800px]:[--call-top:4.25rem]',
              corner.startsWith('top') && 'flex-col-reverse',
              corner.endsWith('left') ? 'items-start' : 'items-end',
              // The presentation bar spans the bottom of small screens.
              presenting && 'max-[900px]:[--present-lift:14.75rem]',
            ]
          : 'right-[calc(0.75rem+var(--sidebar-w,0px))] bottom-[7.5rem] items-end sm:bottom-4',
      )}
    >
      {inCall && (
        <>
          {/* Sound is separate from the tiles, so hiding or switching them never cuts anyone off. */}
          {s.remotes.map((p) => (
            <Voice key={p.id} participant={p} onTalking={onTalking} />
          ))}
          {me && <Voice participant={me} silent onTalking={onTalking} />}
        </>
      )}
      {inCall && shown.length > 0 && (
        <div
          {...drag}
          className={cn(
            'pointer-events-auto grid max-h-[calc(100dvh-var(--board-top,0px)-var(--dock-top,5rem)-11rem)] cursor-grab select-none gap-2 overflow-y-auto overscroll-contain p-0.5 active:cursor-grabbing',
            shown.length > 4 ? 'grid-cols-2' : 'grid-cols-1',
            view === 'speaker' && 'touch-none',
          )}
        >
          {shown.map((p) => (
            <Tile key={p.id} participant={p} speaking={talking.has(p.id)} mirrored={p.id === ME} />
          ))}
        </div>
      )}
      {inCall && view === 'hidden' && names.length > 0 && (
        <p className="pointer-events-auto flex max-w-56 items-center gap-1.5 rounded-lg border bg-card px-2.5 py-1.5 text-xs shadow">
          <Volume2 className="size-3.5 shrink-0 text-brand" />
          <span className="truncate">{names.join(', ')}</span>
        </p>
      )}
      {recording && !inCall && (
        <p className="pointer-events-auto max-w-60 rounded-lg border bg-card px-3 py-2 text-xs shadow">
          <span className="font-medium text-destructive">● Recording is on.</span> If you join the
          call, your voice is recorded too.
        </p>
      )}
      <div className="pointer-events-auto flex items-center gap-1 rounded-xl border bg-card p-1 shadow-lg">
        {inCall ? (
          <>
            <span
              {...drag}
              title="Drag to another corner"
              className="flex h-9 w-5 cursor-grab touch-none items-center justify-center text-muted-foreground active:cursor-grabbing"
            >
              <GripVertical className="size-4" />
            </span>
            {s.status === 'reconnecting' && (
              <span className="px-2 text-highlight-foreground text-xs">Reconnecting…</span>
            )}
            <IconButton
              label={s.micOn ? 'Mute' : 'Unmute'}
              off={!s.micOn}
              onClick={() => call.setMic(!s.micOn)}
            >
              {s.micOn ? <Mic /> : <MicOff />}
            </IconButton>
            {FEATURES.videoCalls && (
              <IconButton
                label={s.camOn ? 'Turn camera off' : 'Turn camera on'}
                off={!s.camOn}
                onClick={() => call.setCam(!s.camOn)}
              >
                {s.camOn ? <Video /> : <VideoOff />}
              </IconButton>
            )}
            <DeviceMenu call={call} state={s} />
            <DropdownMenu>
              {/* No tooltip: it would come back as the menu closes, over the speaker's name. */}
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-9"
                  aria-label="Call view"
                  title="Call view"
                >
                  <ViewIcon />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuRadioGroup
                  value={view}
                  onValueChange={(v) => {
                    setChosen(v as View);
                    setPicked(presenting);
                  }}
                >
                  {VIEWS.map(({ value, label, icon: Icon }) => (
                    <DropdownMenuRadioItem key={value} value={value}>
                      <Icon /> {label}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
                <DropdownMenuSeparator />
                {/* The same as dragging, for keyboards. */}
                <DropdownMenuRadioGroup
                  value={corner}
                  onValueChange={(c) => setCorner(c as Corner)}
                >
                  {CORNERS.map(({ value, label }) => (
                    <DropdownMenuRadioItem key={value} value={value}>
                      {label}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="icon"
                  aria-label="Leave call"
                  className="size-9 bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  onClick={() => {
                    call.leave();
                    onLeave?.();
                  }}
                >
                  <PhoneOff />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Leave call</TooltipContent>
            </Tooltip>
          </>
        ) : (
          <Button
            className={cn(
              'h-9 bg-brand-fill text-brand-fill-foreground hover:bg-brand-fill/85',
              compact ? 'w-9 px-0' : 'px-4',
            )}
            aria-label={compact ? 'Join call' : undefined}
            disabled={s.status === 'joining'}
            onClick={() => void call.join()}
          >
            {FEATURES.videoCalls ? <Video /> : <Mic />}{' '}
            {!compact && (s.status === 'joining' ? 'Joining…' : 'Join call')}
          </Button>
        )}
      </div>
      {s.error && (
        <p className="pointer-events-auto max-w-64 rounded-lg border bg-card px-3 py-2 text-destructive text-xs shadow">
          {s.error}
        </p>
      )}
    </div>
  );
}

/** Drag handlers for the panel: it follows the pointer, then settles in the nearest corner. */
function useDragToCorner(
  panel: React.RefObject<HTMLDivElement | null>,
  setCorner: (corner: Corner) => void,
) {
  const from = useRef<{ x: number; y: number } | null>(null);
  return {
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      from.current = { x: e.clientX, y: e.clientY };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (!from.current || !panel.current) return;
      panel.current.style.translate = `${e.clientX - from.current.x}px ${e.clientY - from.current.y}px`;
    },
    onPointerUp: (e: React.PointerEvent) => {
      const el = panel.current;
      const start = from.current;
      from.current = null;
      if (!el || !start) return;
      const dropped = el.getBoundingClientRect();
      el.style.translate = '';
      // A click, not a drag.
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 8) return;
      const x = dropped.left + dropped.width / 2 < window.innerWidth / 2 ? 'left' : 'right';
      const y = dropped.top + dropped.height / 2 < window.innerHeight / 2 ? 'top' : 'bottom';
      flushSync(() => setCorner(`${y}-${x}`));
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const home = el.getBoundingClientRect();
      el.animate(
        [
          { translate: `${dropped.left - home.left}px ${dropped.top - home.top}px` },
          { translate: '0 0' },
        ],
        { duration: 200, easing: 'ease-out' },
      );
    },
    // The browser took over (scrolling the tiles by touch): put the panel back.
    onPointerCancel: () => {
      from.current = null;
      if (panel.current) panel.current.style.translate = '';
    },
  };
}

function IconButton({
  label,
  off,
  onClick,
  children,
}: {
  label: string;
  off?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={label}
          onClick={onClick}
          className={cn(
            'size-9',
            off && 'bg-destructive/10 text-destructive hover:bg-destructive/20',
          )}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** One shared AudioContext for every tile's level meter. */
let meterContext: AudioContext | null = null;

/** True while this stream's audio is above speaking level (checked ~6 times a second). */
function useSpeaking(stream: MediaStream, enabled: boolean) {
  const [speaking, setSpeaking] = useState(false);
  const track = stream.getAudioTracks()[0];
  useEffect(() => {
    if (!enabled || !track) {
      setSpeaking(false);
      return;
    }
    meterContext ??= new AudioContext();
    const ctx = meterContext;
    const source = ctx.createMediaStreamSource(new MediaStream([track]));
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    const data = new Uint8Array(analyser.fftSize);
    let quietSince = 0;
    const timer = setInterval(() => {
      if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (const v of data) sum += ((v - 128) / 128) ** 2;
      const loud = Math.sqrt(sum / data.length) > 0.04;
      // Hold the ring for half a second so it doesn't flicker between words.
      if (loud) {
        quietSince = 0;
        setSpeaking(true);
      } else if (!quietSince) quietSince = Date.now();
      else if (Date.now() - quietSince > 500) setSpeaking(false);
    }, 160);
    return () => {
      clearInterval(timer);
      source.disconnect();
    };
  }, [track, enabled]);
  return speaking;
}

/** Plays one person's sound and reports when they talk. Your own is only measured. */
function Voice({
  participant: p,
  silent,
  onTalking,
}: {
  participant: Participant;
  silent?: boolean;
  onTalking: (id: string, on: boolean) => void;
}) {
  const ref = useRef<HTMLAudioElement>(null);
  const speaking = useSpeaking(p.stream, p.hasAudio);
  useEffect(() => {
    onTalking(p.id, speaking);
    return () => onTalking(p.id, false);
  }, [p.id, speaking, onTalking]);
  usePlay(ref, p);
  if (silent) return null;
  // biome-ignore lint/a11y/useMediaCaption: a live call has no captions
  return <audio ref={ref} autoPlay />;
}

/** Keep a media element playing someone's stream. */
function usePlay(ref: React.RefObject<HTMLMediaElement | null>, p: Participant) {
  useEffect(() => {
    const el = ref.current;
    if (el && el.srcObject !== p.stream) el.srcObject = p.stream;
  }, [ref, p.stream]);
  // A new track on the same stream (e.g. camera arriving after audio) needs a nudge to play.
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-run when tracks change, on purpose
  useEffect(() => {
    void ref.current?.play().catch(() => {});
  }, [ref, p.stream, p.hasVideo, p.hasAudio]);
}

function Tile({
  participant: p,
  speaking,
  mirrored,
}: {
  participant: Participant;
  speaking: boolean;
  mirrored?: boolean;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  usePlay(ref, p);

  return (
    <div
      className={cn(
        'relative h-24 w-36 overflow-hidden rounded-xl bg-zinc-900 shadow-md ring-1 ring-border transition-shadow sm:h-28 sm:w-44',
        speaking && 'ring-2 ring-brand',
      )}
    >
      {/* Always muted: the sound comes from Voice. */}
      <video
        ref={ref}
        autoPlay
        playsInline
        muted
        className={`size-full object-cover ${p.hasVideo ? '' : 'invisible'} ${mirrored ? '-scale-x-100' : ''}`}
      />
      {!p.hasVideo && (
        <div className="absolute inset-0 flex items-center justify-center">
          <span
            className="flex size-12 items-center justify-center rounded-full text-lg font-semibold text-neutral-900"
            style={{ background: p.color }}
          >
            {truncateText(p.name, 1).toUpperCase()}
          </span>
        </div>
      )}
      <span className="absolute bottom-1 left-1 inline-flex items-center gap-1 rounded-md bg-black/55 px-1.5 py-0.5 text-[11px] text-white">
        {!p.hasAudio && <MicOff className="size-3" />}
        {p.owner && <Crown className="size-3 text-highlight" aria-label="Host" />}
        {p.name}
      </span>
    </div>
  );
}
