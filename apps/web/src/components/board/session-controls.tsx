'use client';

import type { Board } from '@mentroo/shared';
import { Circle, Mic, Square } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};

export function SessionControls({
  session,
  isOwner,
  recording,
  onStart,
  onEnd,
}: {
  session: Board['activeSession'];
  isOwner: boolean;
  recording: boolean;
  onStart: () => void | Promise<void>;
  onEnd: () => void | Promise<void>;
}) {
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!session) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [session]);

  const run = async (fn: () => void | Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  if (!session) {
    if (!isOwner) return null;
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            className="h-9 shadow-xs"
            aria-label="Start session"
            disabled={busy}
            onClick={() => run(onStart)}
          >
            <Circle className="fill-current" />{' '}
            <span className="hidden sm:inline">Start session</span>
          </Button>
        </TooltipTrigger>
        <TooltipContent>Start session: records the board and the call for replay</TooltipContent>
      </Tooltip>
    );
  }

  const elapsed = now - new Date(session.startedAt).getTime();
  const left = session.endsAt ? new Date(session.endsAt).getTime() - now : null;
  return (
    <div className="inline-flex h-9 items-center overflow-hidden rounded-lg border bg-card text-sm shadow-xs">
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex h-full items-center gap-2 px-3 font-medium tabular-nums">
            <span className="relative flex size-2.5">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-destructive opacity-60" />
              <span className="relative inline-flex size-2.5 rounded-full bg-destructive" />
            </span>
            {/* The last 10 minutes of a guest's session count down instead (same width). */}
            {left !== null && left < 10 * 60_000 ? (
              <span className="rounded bg-highlight px-1.5 py-0.5 text-highlight-foreground text-xs">
                {clock(left)} left
              </span>
            ) : (
              clock(elapsed)
            )}
            {recording && <Mic className="size-3.5 text-muted-foreground" />}
          </span>
        </TooltipTrigger>
        <TooltipContent>
          {recording ? 'Recording the board and audio' : 'Recording the board'}
        </TooltipContent>
      </Tooltip>
      {isOwner ? (
        <Button
          variant="ghost"
          className="h-full rounded-none border-l"
          disabled={busy}
          onClick={() => run(onEnd)}
        >
          <Square className="fill-current" /> End
        </Button>
      ) : (
        <span className="border-l px-3 text-muted-foreground">Session</span>
      )}
    </div>
  );
}
