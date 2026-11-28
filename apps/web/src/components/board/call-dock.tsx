'use client';

import { Crown, Mic, MicOff, PhoneOff, Video, VideoOff } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { BoardCall, CallState, Participant } from '@/lib/call';
import { cn } from '@/lib/utils';

function useCall(call: BoardCall): CallState {
  return useSyncExternalStore(
    (fn) => call.subscribe(fn),
    () => call.snapshot,
    () => call.snapshot,
  );
}

/** Faces next to the board, and the call buttons. Bottom-right, out of the drawing tools' way. */
export function CallDock({ call }: { call: BoardCall }) {
  const s = useCall(call);
  const [collapsed, setCollapsed] = useState(false);
  const inCall = s.status === 'joined' || s.status === 'reconnecting';

  return (
    <div className="pointer-events-none absolute right-3 bottom-16 z-10 flex flex-col items-end gap-2 sm:bottom-4">
      {inCall && !collapsed && (
        <div
          className={cn(
            'pointer-events-auto grid max-h-[calc(100dvh-12rem)] gap-2 overflow-y-auto overscroll-contain p-0.5',
            s.remotes.length + 1 > 4 ? 'grid-cols-2' : 'grid-cols-1',
          )}
        >
          {s.remotes.map((p) => (
            <Tile key={p.userId} participant={p} />
          ))}
          {s.local && (
            <Tile
              participant={{
                userId: 'me',
                name: 'You',
                color: 'var(--primary)',
                owner: false,
                stream: s.local,
                hasVideo: s.camOn,
                hasAudio: s.micOn,
              }}
              muted
              mirrored
            />
          )}
        </div>
      )}
      <div className="pointer-events-auto flex items-center gap-1 rounded-xl border bg-card p-1 shadow-lg">
        {inCall ? (
          <>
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
            <IconButton
              label={s.camOn ? 'Turn camera off' : 'Turn camera on'}
              off={!s.camOn}
              onClick={() => call.setCam(!s.camOn)}
            >
              {s.camOn ? <Video /> : <VideoOff />}
            </IconButton>
            <Button
              variant="ghost"
              size="sm"
              className="h-9 text-muted-foreground"
              onClick={() => setCollapsed((c) => !c)}
            >
              {collapsed ? `Show (${s.remotes.length + 1})` : 'Hide'}
            </Button>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="icon"
                  aria-label="Leave call"
                  className="size-9 bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  onClick={() => call.leave()}
                >
                  <PhoneOff />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Leave call</TooltipContent>
            </Tooltip>
          </>
        ) : (
          <Button
            className="h-9 bg-success px-4 text-success-foreground hover:bg-success/90"
            disabled={s.status === 'joining'}
            onClick={() => void call.join()}
          >
            <Video /> {s.status === 'joining' ? 'Joining…' : 'Join call'}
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

function Tile({
  participant: p,
  muted,
  mirrored,
}: {
  participant: Participant;
  muted?: boolean;
  mirrored?: boolean;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const speaking = useSpeaking(p.stream, p.hasAudio);
  useEffect(() => {
    const v = ref.current;
    if (v && v.srcObject !== p.stream) {
      v.srcObject = p.stream;
      void v.play().catch(() => {});
    }
  }, [p.stream]);
  // A new track on the same stream (e.g. camera arriving after audio) needs a nudge to play.
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-run when tracks change, on purpose
  useEffect(() => {
    void ref.current?.play().catch(() => {});
  }, [p.hasVideo, p.hasAudio]);

  return (
    <div
      className={cn(
        'relative h-24 w-36 overflow-hidden rounded-xl bg-zinc-900 shadow-md ring-1 ring-border transition-shadow sm:h-28 sm:w-44',
        speaking && 'ring-2 ring-success',
      )}
    >
      {/* The element always exists so remote audio plays even with the camera off. */}
      <video
        ref={ref}
        autoPlay
        playsInline
        muted={muted}
        className={`size-full object-cover ${p.hasVideo ? '' : 'invisible'} ${mirrored ? '-scale-x-100' : ''}`}
      />
      {!p.hasVideo && (
        <div className="absolute inset-0 flex items-center justify-center">
          <span
            className="flex size-12 items-center justify-center rounded-full text-lg font-semibold text-neutral-900"
            style={{ background: p.color }}
          >
            {p.name.slice(0, 1).toUpperCase()}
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
