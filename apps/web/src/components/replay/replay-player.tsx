'use client';

import '@excalidraw/excalidraw/index.css';
import { CaptureUpdateAction, Excalidraw } from '@excalidraw/excalidraw';
import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { BinaryFileData, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { b64, DOC, type Replay } from '@mentroo/shared';
import { ArrowLeft, Pause, Play } from 'lucide-react';
import Link from 'next/link';
import { useTheme } from 'next-themes';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Y from 'yjs';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Slider } from '@/components/ui/slider';
import { Spinner } from '@/components/ui/spinner';
import { ApiError, api } from '@/lib/api';
import { blobToDataUrl, type FileMeta } from '@/lib/board-sync';

const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const SPEEDS = [1, 1.5, 2];

interface Segment {
  offsetMs: number;
  durationMs: number;
  audio: HTMLAudioElement;
}

/** An audio element for a MediaRecorder file, with its real duration (they report Infinity). */
async function loadSegment(
  chunks: string[],
  mime: string,
  offsetMs: number,
): Promise<Segment | null> {
  try {
    const parts = await Promise.all(
      chunks.map((u) => fetch(u).then((r) => (r.ok ? r.blob() : Promise.reject()))),
    );
    const audio = new Audio(URL.createObjectURL(new Blob(parts, { type: mime })));
    audio.preload = 'auto';
    await new Promise<void>((resolve, reject) => {
      audio.onloadedmetadata = () => resolve();
      audio.onerror = () => reject(audio.error);
    });
    if (!Number.isFinite(audio.duration)) {
      await new Promise<void>((resolve) => {
        audio.ontimeupdate = () => {
          audio.ontimeupdate = null;
          resolve();
        };
        audio.currentTime = 1e101;
      });
      audio.currentTime = 0;
    }
    return {
      offsetMs,
      durationMs: (Number.isFinite(audio.duration) ? audio.duration : 0) * 1000,
      audio,
    };
  } catch {
    return null;
  }
}

export function ReplayPlayer({ boardId, sessionId }: { boardId: string; sessionId: string }) {
  const { resolvedTheme } = useTheme();
  const [data, setData] = useState<Replay | null>(null);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [excalidraw, setExcalidraw] = useState<ExcalidrawImperativeAPI | null>(null);
  const [segments, setSegments] = useState<Segment[]>([]);
  const [audioReady, setAudioReady] = useState(false);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);

  useEffect(() => {
    api
      .replay(sessionId)
      .then(setData, (e) =>
        setError(
          e instanceof ApiError
            ? { code: e.code, message: e.message }
            : { code: 'error', message: String(e) },
        ),
      );
  }, [sessionId]);

  useEffect(() => {
    if (!data) return;
    let cancelled = false;
    void Promise.all(data.audio.map((a) => loadSegment(a.chunks, a.mime, a.offsetMs))).then(
      (loaded) => {
        if (cancelled) return;
        setSegments(loaded.filter((s): s is Segment => s !== null));
        setAudioReady(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [data]);

  const updates = useMemo(
    () => data?.updates.map(([at, u]) => [at, b64.decode(u)] as const) ?? [],
    [data],
  );
  const duration = useMemo(() => {
    if (!data) return 0;
    const lastUpdate = updates.at(-1)?.[0] ?? 0;
    const lastAudio = Math.max(0, ...segments.map((s) => s.offsetMs + s.durationMs));
    return Math.max(data.session.durationMs ?? 0, lastUpdate, lastAudio);
  }, [data, updates, segments]);

  /* ---- board at time t: replay the doc up to t (rebuilding when seeking backwards) */
  const state = useRef<{ doc: Y.Doc; applied: number; at: number } | null>(null);
  const loadedFiles = useRef(new Set<string>());

  const freshDoc = useCallback(() => {
    const doc = new Y.Doc();
    if (data?.startState) Y.applyUpdate(doc, b64.decode(data.startState));
    return { doc, applied: 0, at: -1 };
  }, [data]);

  const render = useCallback(
    (doc: Y.Doc) => {
      if (!excalidraw) return;
      const elements = [...doc.getMap<OrderedExcalidrawElement>(DOC.elements).values()].sort(
        (a, b) => ((a.index ?? '') < (b.index ?? '') ? -1 : 1),
      );
      excalidraw.updateScene({ elements, captureUpdate: CaptureUpdateAction.NEVER });
      const files = doc.getMap<FileMeta>(DOC.files);
      for (const el of elements) {
        if (el.type !== 'image' || !el.fileId || loadedFiles.current.has(el.fileId)) continue;
        const meta = files.get(el.fileId);
        if (!meta) continue;
        const fileId = el.fileId;
        loadedFiles.current.add(fileId);
        void api
          .fileUrl(boardId, fileId)
          .then(({ url }) => fetch(url))
          .then((r) => r.blob())
          .then(blobToDataUrl)
          .then((dataURL) =>
            excalidraw.addFiles([
              {
                id: fileId,
                mimeType: meta.mimeType as BinaryFileData['mimeType'],
                created: meta.created,
                dataURL: dataURL as BinaryFileData['dataURL'],
              },
            ]),
          )
          .catch(() => loadedFiles.current.delete(fileId));
      }
    },
    [excalidraw, boardId],
  );

  const showAt = useCallback(
    (ms: number) => {
      if (!data || !excalidraw) return;
      if (!state.current || ms < state.current.at) state.current = freshDoc();
      const s = state.current;
      let changed = s.at < 0;
      while (s.applied < updates.length && (updates[s.applied]?.[0] ?? Infinity) <= ms) {
        Y.applyUpdate(s.doc, updates[s.applied]?.[1] as Uint8Array);
        s.applied++;
        changed = true;
      }
      s.at = ms;
      if (changed) render(s.doc);
    },
    [data, excalidraw, updates, freshDoc, render],
  );

  // Frame the whole session's work once, then show the start.
  useEffect(() => {
    if (!data || !excalidraw) return;
    const end = freshDoc();
    for (const [, u] of updates) Y.applyUpdate(end.doc, u);
    render(end.doc);
    excalidraw.scrollToContent(undefined, { fitToContent: true });
    state.current = null;
    showAt(0);
  }, [data, excalidraw, updates, freshDoc, render, showAt]);

  /* ---- clock: audio leads while a segment plays; otherwise wall time */
  const tRef = useRef(0);
  tRef.current = t;
  useEffect(() => {
    if (!playing) {
      for (const s of segments) s.audio.pause();
      return;
    }
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = (now - last) * speed;
      last = now;
      let next = tRef.current + dt;
      const active = segments.find((s) => next >= s.offsetMs && next < s.offsetMs + s.durationMs);
      for (const s of segments) {
        if (s !== active) {
          if (!s.audio.paused) s.audio.pause();
          continue;
        }
        s.audio.playbackRate = speed;
        const want = (next - s.offsetMs) / 1000;
        if (s.audio.paused) {
          s.audio.currentTime = want;
          void s.audio.play().catch(() => {});
        } else if (Math.abs(s.audio.currentTime - want) > 0.4) {
          s.audio.currentTime = want;
        } else {
          next = s.offsetMs + s.audio.currentTime * 1000;
        }
      }
      if (next >= duration) {
        next = duration;
        setPlaying(false);
      }
      setT(next);
      showAt(next);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, segments, duration, showAt]);

  const seek = (ms: number) => {
    setT(ms);
    showAt(ms);
    for (const s of segments)
      if (!s.audio.paused) s.audio.currentTime = Math.max(0, (ms - s.offsetMs) / 1000);
  };

  if (error)
    return (
      <div className="flex h-full items-center justify-center p-6">
        <Card className="w-full max-w-sm">
          <CardHeader>
            <CardTitle className="text-xl">
              {error.code === 'sign_in_required'
                ? 'Sign in to watch replays'
                : 'Replay not available'}
            </CardTitle>
            <CardDescription>{error.message}</CardDescription>
          </CardHeader>
          <CardFooter className="gap-2">
            <Button variant="outline" className="flex-1" asChild>
              <Link href={`/b/${boardId}`}>Back to board</Link>
            </Button>
            {error.code === 'sign_in_required' && (
              <Button className="flex-1" asChild>
                <Link
                  href={`/login?next=${encodeURIComponent(`/b/${boardId}/replay/${sessionId}`)}`}
                >
                  Sign in
                </Link>
              </Button>
            )}
          </CardFooter>
        </Card>
      </div>
    );

  const started = data ? new Date(data.session.startedAt) : null;
  return (
    <div className="board-canvas fixed inset-0 flex flex-col">
      <header className="flex items-center gap-3 border-b bg-card px-3 py-2">
        <Button variant="ghost" size="sm" asChild>
          <Link href={`/b/${boardId}`}>
            <ArrowLeft /> Board
          </Link>
        </Button>
        <div className="text-sm">
          <span className="font-medium">Session replay</span>
          {started && (
            <span className="text-muted-foreground">
              {' · '}
              {started.toLocaleDateString(undefined, {
                weekday: 'short',
                day: 'numeric',
                month: 'short',
              })}{' '}
              {started.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
            </span>
          )}
        </div>
        {data && !data.session.hasAudio && (
          <span className="ml-auto text-muted-foreground text-xs">No audio was recorded</span>
        )}
      </header>
      <div className="relative min-h-0 flex-1">
        {(!data || !audioReady) && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-background/70">
            <Spinner className="size-6" />
          </div>
        )}
        <Excalidraw
          excalidrawAPI={setExcalidraw}
          theme={resolvedTheme === 'dark' ? 'dark' : 'light'}
          viewModeEnabled
          zenModeEnabled
          UIOptions={{
            canvasActions: { export: false, loadScene: false, saveToActiveFile: false },
          }}
        />
      </div>
      <footer className="flex items-center gap-4 border-t bg-card px-4 py-3">
        <Button
          size="icon"
          aria-label={playing ? 'Pause' : 'Play'}
          disabled={!data || !audioReady}
          className="size-10 shrink-0 rounded-full"
          onClick={() => {
            if (!playing && t >= duration) seek(0);
            setPlaying((p) => !p);
          }}
        >
          {playing ? <Pause className="size-5" /> : <Play className="size-5 translate-x-px" />}
        </Button>
        <span className="w-24 shrink-0 text-muted-foreground text-sm tabular-nums">
          {clock(t)} / {clock(duration)}
        </span>
        <Slider
          aria-label="Position"
          min={0}
          max={Math.max(1, duration)}
          step={100}
          value={[Math.min(t, duration)]}
          onValueChange={([v]) => seek(v ?? 0)}
          className="flex-1"
        />
        <Button
          variant="ghost"
          size="sm"
          className="w-12 shrink-0"
          onClick={() => setSpeed((s) => SPEEDS[(SPEEDS.indexOf(s) + 1) % SPEEDS.length] ?? 1)}
        >
          {speed}×
        </Button>
      </footer>
    </div>
  );
}
