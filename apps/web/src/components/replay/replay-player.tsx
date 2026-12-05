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
import { LogoMark } from '@/components/logo';
import { type ReplayReading, readingAt, sameReading } from '@/components/reader/reading';
import { ReplayReader } from '@/components/reader/replay-reader';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Slider } from '@/components/ui/slider';
import { Spinner } from '@/components/ui/spinner';
import { ApiError, api } from '@/lib/api';
import { blobToDataUrl, type FileMeta } from '@/lib/board-sync';
import { applyCanvasBackground, excalidrawReady } from '@/lib/canvas-background';

const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const SPEEDS = [1, 1.5, 2];
/** A snapshot of the board every this many changes, for fast seeking backwards. */
const CHECKPOINT_EVERY = 400;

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
  // The PDF the host was reading at this moment, if any.
  const [reading, setReading] = useState<ReplayReading | null>(null);
  const [segments, setSegments] = useState<Segment[]>([]);
  const [audioReady, setAudioReady] = useState(false);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);

  useEffect(() => {
    document.title = 'Recording · Mentroo';
  }, []);

  const dark = resolvedTheme === 'dark';
  useEffect(() => {
    if (!excalidraw) return;
    const stop = new AbortController();
    void excalidrawReady(excalidraw, stop.signal).then(() =>
      applyCanvasBackground(excalidraw, dark),
    );
    return () => stop.abort();
  }, [excalidraw, dark]);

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

  const tRef = useRef(0);
  tRef.current = t;
  const playingRef = useRef(false);
  playingRef.current = playing;

  /* ---- the session's changes, fetched a page at a time; playback starts with the first */
  const updates = useRef<(readonly [number, Uint8Array])[]>([]);
  const [loadedCount, setLoadedCount] = useState(0);
  const [allLoaded, setAllLoaded] = useState(false);

  useEffect(() => {
    if (!data) return;
    let cancelled = false;
    updates.current = [];
    void (async () => {
      let after: number | undefined;
      for (;;) {
        let page: Awaited<ReturnType<typeof api.replayUpdates>>;
        try {
          page = await api.replayUpdates(sessionId, after);
        } catch {
          // A dropped request: try that page again shortly.
          await new Promise((r) => setTimeout(r, 1500));
          if (cancelled) return;
          continue;
        }
        if (cancelled) return;
        for (const [at, u] of page.updates) updates.current.push([at, b64.decode(u)] as const);
        setLoadedCount(updates.current.length);
        if (page.next === null) break;
        after = page.next;
      }
      setAllLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [data, sessionId]);

  const duration = useMemo(() => {
    if (!data) return 0;
    const lastUpdate = loadedCount ? (updates.current[loadedCount - 1]?.[0] ?? 0) : 0;
    const lastAudio = Math.max(0, ...segments.map((s) => s.offsetMs + s.durationMs));
    return Math.max(data.session.durationMs ?? 0, lastUpdate, lastAudio);
  }, [data, loadedCount, segments]);

  /*
   * ---- the board at time t. Going forward applies the next changes; going back restarts
   * from the nearest snapshot (one every CHECKPOINT_EVERY changes), so a seek costs at most
   * that many changes however long the session is.
   */
  const state = useRef<{ doc: Y.Doc; applied: number; at: number } | null>(null);
  const checkpoints = useRef<{ applied: number; at: number; snapshot: Uint8Array }[]>([]);
  const loadedFiles = useRef(new Set<string>());

  const startDoc = useCallback(() => {
    const doc = new Y.Doc();
    if (data?.startState) Y.applyUpdate(doc, b64.decode(data.startState));
    return doc;
  }, [data]);

  const render = useCallback(
    (doc: Y.Doc) => {
      if (!excalidraw) return;
      const elements = [...doc.getMap<OrderedExcalidrawElement>(DOC.elements).values()].sort(
        (a, b) => ((a.index ?? '') < (b.index ?? '') ? -1 : 1),
      );
      excalidraw.updateScene({ elements, captureUpdate: CaptureUpdateAction.NEVER });
      const now = readingAt(doc);
      setReading((was) => (sameReading(was, now) ? was : now));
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
      const list = updates.current;
      let s = state.current;
      if (!s || ms < s.at) {
        // Back in time: the last snapshot taken at or before `ms`, else the start.
        const cp = checkpoints.current.findLast((c) => c.at <= ms);
        const doc = startDoc();
        if (cp) Y.applyUpdate(doc, cp.snapshot);
        s?.doc.destroy();
        s = { doc, applied: cp?.applied ?? 0, at: -1 };
        state.current = s;
      }
      let changed = s.at < 0;
      while (s.applied < list.length && (list[s.applied]?.[0] ?? Infinity) <= ms) {
        Y.applyUpdate(s.doc, list[s.applied]?.[1] as Uint8Array);
        s.applied++;
        changed = true;
        const last = checkpoints.current.at(-1);
        if (s.applied % CHECKPOINT_EVERY === 0 && (!last || last.applied < s.applied))
          checkpoints.current.push({
            applied: s.applied,
            at: list[s.applied - 1]?.[0] ?? 0,
            snapshot: Y.encodeStateAsUpdate(s.doc),
          });
      }
      s.at = ms;
      if (changed) render(s.doc);
    },
    [data, excalidraw, startDoc, render],
  );

  // Frame the session's work: from the first page at once, then again from the whole session
  // once it's all here, unless playback has started (the view shouldn't jump mid-watch).
  const framed = useRef<'none' | 'partial' | 'full'>('none');
  useEffect(() => {
    if (!data || !excalidraw || (loadedCount === 0 && !allLoaded)) return;
    const want = allLoaded ? 'full' : 'partial';
    if (framed.current === 'full' || (framed.current === 'partial' && want === 'partial')) return;
    if (framed.current === 'partial' && tRef.current > 0) {
      framed.current = 'full';
      return;
    }
    framed.current = want;
    showAt(Number.POSITIVE_INFINITY);
    excalidraw.scrollToContent(undefined, { fitToContent: true });
    showAt(tRef.current);
  }, [data, excalidraw, loadedCount, allLoaded, showAt]);

  // While paused past what's loaded, show newly arrived changes.
  useEffect(() => {
    if (loadedCount && !playingRef.current) showAt(tRef.current);
  }, [loadedCount, showAt]);

  /* ---- clock: audio leads while a segment plays; otherwise wall time */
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
                ? 'Sign in to watch recordings'
                : 'Recording not available'}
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
        <div className="flex items-center gap-2 text-sm">
          <LogoMark className="size-6" />
          <span className="font-medium">Recording</span>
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
        <span className="ml-auto flex items-center gap-3 text-muted-foreground text-xs">
          {data && !allLoaded && (
            <span className="inline-flex items-center gap-1.5">
              <Spinner className="size-3" /> Loading the rest of the recording…
            </span>
          )}
          {data && !data.session.hasAudio && <span>No audio was recorded</span>}
        </span>
      </header>
      <div className="relative flex min-h-0 flex-1">
        <div className="relative min-w-0 flex-1">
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
        {reading && (
          <div
            className={
              reading.full ? 'absolute inset-0 z-10' : 'w-[46%] min-w-80 shrink-0 border-l'
            }
          >
            <ReplayReader boardId={boardId} reading={reading} />
          </div>
        )}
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
