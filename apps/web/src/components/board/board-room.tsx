'use client';

import '@excalidraw/excalidraw/index.css';
import {
  CaptureUpdateAction,
  Excalidraw,
  useDevice,
  useHandleLibrary,
  WelcomeScreen,
} from '@excalidraw/excalidraw';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { HocuspocusProvider } from '@hocuspocus/provider';
import {
  type Board,
  type CollabEvent,
  colorFor,
  DOC,
  LIMITS,
  type Me,
  type Presence,
} from '@mentroo/shared';
import { BookOpen, CloudCheck, CloudOff, CloudUpload, LoaderCircle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import type { IndexeddbPersistence } from 'y-indexeddb';
import * as Y from 'yjs';
import { LogoMark, Wordmark } from '@/components/logo';
import { Reader, type ReaderLayout, useLeaderReading } from '@/components/reader/reader';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { api } from '@/lib/api';
import { batched, FRAME_MS } from '@/lib/batch';
import { BoardSync } from '@/lib/board-sync';
import { BoardCall } from '@/lib/call';
import { applyCanvasBackground } from '@/lib/canvas-background';
import { EMBED_SITES } from '@/lib/embeds';
import { env } from '@/lib/env';
import { libraryAdapter, nameThisTab } from '@/lib/library';
import { keepLocally } from '@/lib/local-boards';
import { collaboratorsFrom, PresenceSync } from '@/lib/presence';
import { accessToken } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import { ClaimBanner, GuestBanner, SavePrompt } from './banners';
import { BoardBrand, BoardMark } from './board-brand';
import { BoardMenu, BoardSheet } from './board-sheet';
import { CallDock } from './call-dock';
import { PeoplePanel } from './people-panel';
import { PresentBar, PresentButton, usePresence } from './present';
import { SessionControls } from './session-controls';
import { SessionsPanel } from './sessions-panel';
import { ToolDock } from './tool-dock';
import { useSessionRecorder } from './use-session-recorder';

type Status = 'connecting' | 'live' | 'offline' | 'denied' | 'full';

export function BoardRoom({ initialBoard, me }: { initialBoard: Board; me: Me }) {
  const router = useRouter();
  const { resolvedTheme } = useTheme();
  const dark = resolvedTheme === 'dark';
  const [board, setBoard] = useState(initialBoard);
  const [excalidraw, setExcalidraw] = useState<ExcalidrawImperativeAPI | null>(null);
  const [status, setStatus] = useState<Status>('connecting');
  const [synced, setSynced] = useState(false);
  const [session, setSession] = useState(initialBoard.activeSession);
  const [panel, setPanel] = useState(false);
  const [savePrompt, setSavePrompt] = useState<string | null>(null);
  const syncRef = useRef<BoardSync | null>(null);
  const [presence, setPresence] = useState<PresenceSync | null>(null);
  const presentation = usePresence(presence);
  const narrow = useNarrow();
  // The board's own width: the reader beside it can leave it narrow on a wide screen.
  const boardArea = useRef<HTMLDivElement>(null);
  const [boardNarrow, setBoardNarrow] = useState(false);
  useEffect(() => {
    const el = boardArea.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBoardNarrow(el.clientWidth < 800));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const tight = narrow || boardNarrow;
  const isOwner = board.role === 'owner';
  const canDraw = isOwner || board.everyoneCanDraw;

  // One Yjs doc, provider and call per mount. Created and destroyed in the same effect, so
  // React's development double-mount gets a fresh, working connection.
  const [conn, setConn] = useState<{
    doc: Y.Doc;
    provider: HocuspocusProvider;
    call: BoardCall;
    local: IndexeddbPersistence;
  } | null>(null);
  // The board from this browser's copy, before the server answers (only if there is one).
  const [localReady, setLocalReady] = useState(false);
  useEffect(() => {
    const doc = new Y.Doc();
    const local = keepLocally(me.id, initialBoard.id, doc);
    void local.whenSynced.then(() => {
      if (doc.getMap(DOC.elements).size > 0) setLocalReady(true);
    });
    const provider = new HocuspocusProvider({
      url: env.collabUrl,
      name: initialBoard.id,
      document: doc,
      token: async () => (await accessToken()) ?? '',
    });
    const call = new BoardCall(
      initialBoard.id,
      provider.awareness as NonNullable<typeof provider.awareness>,
    );
    setConn({ doc, provider, call, local });
    return () => {
      call.leave();
      syncRef.current?.dispose();
      syncRef.current = null;
      provider.destroy();
      void local.destroy();
      doc.destroy();
      setConn(null);
      setSynced(false);
      setLocalReady(false);
    };
  }, [initialBoard.id, me.id]);
  const doc = conn?.doc ?? null;
  const provider = conn?.provider ?? null;
  const call = conn?.call ?? null;
  const awareness = provider?.awareness ?? null;
  const local = conn?.local ?? null;

  useEffect(() => {
    if (!provider) return;
    const color = colorFor(me.id);
    awareness?.setLocalStateField('user', {
      id: me.id,
      name: me.displayName,
      color,
      owner: isOwner,
    } satisfies Presence['user']);
    const onStatus = ({ status }: { status: string }) =>
      setStatus((s) =>
        s === 'denied' || s === 'full'
          ? s
          : status === 'connected'
            ? 'live'
            : status === 'connecting'
              ? 'connecting'
              : 'offline',
      );
    const onSynced = () => setSynced(true);
    const onDenied = ({ reason }: { reason: string }) =>
      setStatus(reason === 'board_full' ? 'full' : 'denied');
    const onStateless = ({ payload }: { payload: string }) => {
      const event = JSON.parse(payload) as CollabEvent;
      if (event.type === 'session.started') {
        setSession({ id: event.sessionId, startedAt: event.startedAt, endsAt: event.endsAt });
        if (!isOwner) announceRecording(`${initialBoard.ownerName} started recording`);
      }
      if (event.type === 'board.removed') {
        void local?.clearData();
        call?.leave();
        provider.destroy();
        setStatus('denied');
        return;
      }
      if (event.type === 'call.muted' && call?.snapshot.micOn) {
        call.setMic(false);
        toast.message(`${initialBoard.ownerName} muted you`, {
          description: 'You can unmute yourself when you want to speak.',
        });
      }
      if (event.type === 'board.settings') {
        setBoard((b) => ({ ...b, everyoneCanDraw: event.everyoneCanDraw }));
        if (!isOwner)
          toast.message(
            event.everyoneCanDraw
              ? 'You can draw on the board now'
              : 'The board is view-only for now',
          );
      }
      if (event.type === 'session.ended') {
        setSession((l) => (l?.id === event.sessionId ? null : l));
        if (!isOwner)
          toast.message('Recording stopped. It’s in the board’s menu, under Recordings.');
      }
    };
    provider.on('status', onStatus);
    provider.on('synced', onSynced);
    provider.on('authenticationFailed', onDenied);
    provider.on('stateless', onStateless);
    if (provider.isSynced) setSynced(true);
    return () => {
      provider.off('status', onStatus);
      provider.off('synced', onSynced);
      provider.off('authenticationFailed', onDenied);
      provider.off('stateless', onStateless);
    };
  }, [provider, awareness, me, isOwner, call, local, initialBoard.ownerName]);

  const boardName = isOwner ? board.title : `${board.ownerName}’s board`;
  const home = me.isGuest ? '/' : '/dashboard';
  useEffect(() => {
    document.title = `${boardName} · Mentroo`;
  }, [boardName]);

  // Arriving while a session is being recorded: say so before anything else.
  useEffect(() => {
    if (!isOwner && initialBoard.activeSession) announceRecording('This board is being recorded');
  }, [isOwner, initialBoard.activeSession]);

  // Shape libraries: saved in this browser; ones installed from libraries.excalidraw.com come
  // back to this same tab (as #addLibrary=…) and are added here.
  useEffect(() => nameThisTab(), []);
  useHandleLibrary({ excalidrawAPI: excalidraw, adapter: libraryAdapter });

  // Excalidraw hands over its API before it has finished starting: it then loads its initial
  // (empty) scene over whatever is on the canvas. Wait for that before drawing anything, or a
  // board that loads fast (from this browser's copy) can come up blank.
  const [excalidrawReady, setExcalidrawReady] = useState(false);
  useEffect(() => {
    if (!excalidraw) return;
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
      if (excalidraw.getAppState().isLoading) timer = setTimeout(check, 20);
      else setExcalidrawReady(true);
    };
    check();
    return () => {
      clearTimeout(timer);
      setExcalidrawReady(false);
    };
  }, [excalidraw]);

  useEffect(() => {
    if (excalidraw && excalidrawReady) applyCanvasBackground(excalidraw, dark);
  }, [excalidraw, excalidrawReady, dark]);

  // Excalidraw's sidebar (Library) opens over the right edge; our controls there move left of it.
  const [sidebarWidth, setSidebarWidth] = useState(0);
  useEffect(() => {
    if (!excalidraw || !excalidrawReady) return;
    let open = false;
    let frame = 0;
    const measure = () => {
      const el = open ? document.querySelector('.excalidraw .sidebar') : null;
      setSidebarWidth(el ? Math.round(el.getBoundingClientRect().width) : 0);
    };
    const off = excalidraw.onChange((_elements, appState) => {
      if (Boolean(appState.openSidebar) === open) return;
      open = Boolean(appState.openSidebar);
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure); // after the sidebar has rendered
    });
    window.addEventListener('resize', measure);
    return () => {
      off();
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', measure);
    };
  }, [excalidraw, excalidrawReady]);

  // Canvas ↔ doc, once both are ready.
  useEffect(() => {
    if (!excalidraw || !excalidrawReady || !(synced || localReady) || !doc || syncRef.current)
      return;
    const sync = new BoardSync(
      doc,
      excalidraw,
      {
        upload: (fileId, blob) => api.uploadFile(board.id, fileId, blob).then(() => {}),
        download: async (fileId) => {
          const { url } = await api.fileUrl(board.id, fileId);
          const res = await fetch(url);
          if (!res.ok) throw new Error('download failed');
          return res.blob();
        },
      },
      (err) => toast.error(err instanceof Error ? err.message : 'An image could not be uploaded.'),
    );
    syncRef.current = sync;
    sync.loadInitial();
    const flush = () => sync.flush();
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, [excalidraw, excalidrawReady, synced, localReady, doc, board.id]);

  // Other people on the canvas (cursors, laser, selections), and ours to them.
  useEffect(() => {
    if (!excalidraw || !excalidrawReady || !awareness) return;
    const presence = new PresenceSync(excalidraw, awareness);
    setPresence(presence);
    const update = batched(
      () =>
        excalidraw.updateScene({
          collaborators: collaboratorsFrom(awareness),
          captureUpdate: CaptureUpdateAction.NEVER,
        }),
      FRAME_MS,
    );
    awareness.on('change', update);
    update();
    return () => {
      awareness.off('change', update);
      update.cancel();
      presence.dispose();
      setPresence(null);
    };
  }, [excalidraw, excalidrawReady, awareness]);

  const hasSelection = useCallback(
    () => Object.values(excalidraw?.getAppState().selectedElementIds ?? {}).some(Boolean),
    [excalidraw],
  );

  const recorder = useSessionRecorder({ enabled: isOwner, session, call });

  /* ---------------------------------------------------------------- the PDF reader */

  const [reader, setReader] = useState<{ open: boolean; doc?: string | null }>({ open: false });
  // Beside the board or full screen: as you last had it, in this browser.
  const [readerLayout, setLayoutState] = useState<ReaderLayout>(() =>
    typeof localStorage !== 'undefined' && localStorage.getItem(READER_LAYOUT) === 'full'
      ? 'full'
      : 'side',
  );
  const setReaderLayout = (layout: ReaderLayout) => {
    setLayoutState(layout);
    try {
      localStorage.setItem(READER_LAYOUT, layout);
    } catch {}
  };
  const leaderReading = useLeaderReading(awareness, presence);
  // Following someone (or the host presenting) who opens a PDF opens it for you too; when they
  // close it, it closes again, unless you opened it yourself.
  const openedByLeader = useRef(false);
  const leading = Boolean(leaderReading);
  useEffect(() => {
    if (leading) {
      setReader((r) => {
        if (r.open) return r;
        openedByLeader.current = true;
        return { open: true };
      });
    } else if (openedByLeader.current) {
      openedByLeader.current = false;
      setReader({ open: false });
    }
  }, [leading]);
  const toggleReader = () => {
    openedByLeader.current = false;
    setReader((r) => ({ open: !r.open }));
  };

  async function startSession() {
    try {
      const l = await api.startSession(board.id);
      setSession({ id: l.id, startedAt: l.startedAt, endsAt: null });
      toast.message('Recording', {
        description:
          call?.snapshot.status === 'joined'
            ? 'The board and the call’s sound are being recorded. Everyone on the board can see that it’s on.'
            : 'The board is being recorded. Join the call to record its sound too. Everyone on the board can see that it’s on.',
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not start recording.');
    }
  }

  async function endSession() {
    if (!session) return;
    const id = session.id;
    try {
      await recorder.stop();
      await api.endSession(id);
      setSession(null);
      if (me.isGuest) setSavePrompt(id);
      else
        toast.success('Recording saved.', {
          action: {
            label: 'Watch',
            onClick: () => router.push(`/b/${board.id}/replay/${id}`),
          },
        });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not stop recording.');
    }
  }

  async function copyInvite() {
    if (!board.inviteUrl) return;
    try {
      await navigator.clipboard.writeText(board.inviteUrl);
      toast.success('Invite link copied. Share it with anyone you want on the board.');
    } catch {
      // Clipboard blocked (permissions, some in-app browsers): show the link to copy by hand.
      toast.message('Share this link to invite people', {
        description: board.inviteUrl,
        duration: 20_000,
      });
    }
  }

  // The top bar's controls: beside Excalidraw's toolbar on wide screens, in their own row
  // under it on phones (one row there would push both off the edges).
  const boardActions = {
    me,
    boardId: board.id,
    isOwner,
    excalidraw: excalidrawReady ? excalidraw : null,
    onSessions: () => setPanel(true),
    onReader: toggleReader,
  };
  const menu = <BoardSheet {...boardActions} />;

  const controls = (
    <div className="flex items-center gap-2">
      <SaveStatus status={status} provider={provider} canDraw={canDraw} />
      <PeoplePanel
        board={board}
        meId={me.id}
        awareness={awareness}
        presence={presence}
        onBoardChange={setBoard}
        onCopyInvite={copyInvite}
      />
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant={reader.open ? 'secondary' : 'outline'}
            size={tight ? 'icon' : 'default'}
            className="rounded-lg"
            aria-pressed={reader.open}
            onClick={toggleReader}
          >
            <BookOpen /> <span className={cn(tight && 'sr-only')}>Read</span>
          </Button>
        </TooltipTrigger>
        <TooltipContent>Open a PDF and read it together</TooltipContent>
      </Tooltip>
      {isOwner && <PresentButton presence={presence} snapshot={presentation} />}
      <SessionControls
        session={session}
        isOwner={isOwner}
        recording={recorder.recording}
        onStart={startSession}
        onEnd={endSession}
      />
    </div>
  );

  if (status === 'full')
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
        <h1 className="font-semibold text-xl">This board is full</h1>
        <p className="text-muted-foreground">
          {LIMITS.peoplePerBoard} people are on it already. Try again when someone leaves.
        </p>
        <Button className="mt-3" onClick={() => location.reload()}>
          Try again
        </Button>
      </div>
    );

  if (status === 'denied')
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
        <h1 className="font-semibold text-xl">You’re no longer on this board</h1>
        <p className="text-muted-foreground">
          It was deleted, or the host removed you. Ask them for a new invite link if you need it.
        </p>
      </div>
    );

  return (
    <div
      className="board-canvas fixed inset-0 flex flex-col"
      style={{ '--sidebar-w': `${sidebarWidth}px` } as React.CSSProperties}
    >
      {isOwner && me.isGuest && <GuestBanner expiresAt={board.expiresAt} boardId={board.id} />}
      {isOwner && !me.isGuest && !board.saved && (
        <ClaimBanner boardId={board.id} onClaimed={setBoard} />
      )}
      <div className="relative flex min-h-0 flex-1">
        <div ref={boardArea} className="relative min-w-0 flex-1">
          {!synced && !localReady && (
            <div className="absolute inset-0 z-20 flex items-center justify-center bg-background/70">
              <Spinner className="size-6" />
            </div>
          )}
          <Excalidraw
            excalidrawAPI={setExcalidraw}
            theme={dark ? 'dark' : 'light'}
            viewModeEnabled={!canDraw}
            isCollaborating
            onChange={(elements, _state, files) => syncRef.current?.onLocalChange(elements, files)}
            onPointerUpdate={({ pointer, button }) =>
              presence?.pointer({ x: pointer.x, y: pointer.y, tool: pointer.tool }, button)
            }
            UIOptions={{
              canvasActions: {
                loadScene: false,
                saveToActiveFile: false,
                export: false,
                saveAsImage: true,
              },
              tools: { image: true },
            }}
            validateEmbeddable={EMBED_SITES}
            // Exported images and files are named after the board, not "Untitled".
            name={boardName}
            renderTopRightUI={(isMobile) => (isMobile || tight ? null : controls)}
          >
            <BoardBrand
              title={boardName}
              home={home}
              menu={(trigger) => <BoardMenu {...boardActions}>{trigger}</BoardMenu>}
            />
            <ToolDock
              excalidraw={excalidrawReady ? excalidraw : null}
              canDraw={canDraw}
              dark={dark}
            />
            <DesktopMenu>{menu}</DesktopMenu>
            <SecondRowControls narrow={tight} home={home} menu={menu}>
              {controls}
            </SecondRowControls>
            <WelcomeScreen>
              <WelcomeScreen.Center>
                <WelcomeScreen.Center.Logo>
                  <span className="flex items-center gap-2.5 text-foreground">
                    <LogoMark className="size-10" />
                    <Wordmark className="text-3xl" />
                  </span>
                </WelcomeScreen.Center.Logo>
                <WelcomeScreen.Center.Heading>{boardName}</WelcomeScreen.Center.Heading>
                <WelcomeScreen.Center.Menu>
                  <WelcomeScreen.Center.MenuItemHelp />
                </WelcomeScreen.Center.Menu>
              </WelcomeScreen.Center>
            </WelcomeScreen>
          </Excalidraw>
          {call && (
            <CallDock
              call={call}
              recording={Boolean(session)}
              presenting={Boolean(presentation.presenting || presentation.presenter)}
              compact={reader.open && (narrow || readerLayout === 'full')}
            />
          )}
          <PresentBar presence={presence} snapshot={presentation} hasSelection={hasSelection} />
          {panel && (
            <SessionsPanel
              boardId={board.id}
              isGuestOwner={me.isGuest && isOwner}
              canRecord={isOwner}
              onClose={() => setPanel(false)}
            />
          )}
          {savePrompt && <SavePrompt boardId={board.id} onClose={() => setSavePrompt(null)} />}
        </div>
        {reader.open && doc && (
          <ReaderPane
            full={readerLayout === 'full' || narrow}
            onResize={() => excalidraw?.refresh()}
          >
            <Reader
              boardId={board.id}
              doc={doc}
              meId={me.id}
              meName={me.displayName}
              isOwner={isOwner}
              canDraw={canDraw}
              awareness={awareness}
              presence={presence}
              excalidraw={excalidrawReady ? excalidraw : null}
              layout={narrow ? 'full' : readerLayout}
              mobile={narrow}
              leader={leaderReading}
              initialDocument={reader.doc}
              onLayout={setReaderLayout}
              onClose={() => {
                openedByLeader.current = false;
                // Closing it while following someone who reads: stop following.
                if (leaderReading) presence?.follow(null);
                setReader({ open: false });
              }}
            />
          </ReaderPane>
        )}
      </div>
    </div>
  );
}

const READER_WIDTH = 'mentroo:reader-width';
const READER_LAYOUT = 'mentroo:reader-layout';

/**
 * Where the reader sits: beside the board, as wide as you drag it (kept in this browser), or
 * over the whole board.
 */
function ReaderPane({
  full,
  onResize,
  children,
}: {
  full: boolean;
  onResize: () => void;
  children: React.ReactNode;
}) {
  const [width, setWidth] = useState(() => {
    const saved = Number(
      typeof localStorage === 'undefined' ? 0 : localStorage.getItem(READER_WIDTH),
    );
    return saved > 0 ? saved : Math.round(window.innerWidth * 0.46);
  });
  const clamp = (w: number) => Math.max(360, Math.min(window.innerWidth - 360, w));
  const shown = clamp(width);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the board re-measures after a resize
  useEffect(() => {
    const t = setTimeout(onResize, 50);
    return () => clearTimeout(t);
  }, [shown, full]);

  // One element either way, so switching keeps the reader as it is (page, zoom, tool).
  return (
    <div
      className={
        full
          ? 'absolute inset-0 z-30'
          : 'relative z-10 shrink-0 border-l shadow-[-4px_0_12px_-8px_rgb(0_0_0/0.25)]'
      }
      style={full ? undefined : { width: shown }}
    >
      {/* biome-ignore lint/a11y/useSemanticElements: a draggable divider, not a horizontal rule */}
      <div
        hidden={full}
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize the reader"
        aria-valuenow={shown}
        tabIndex={0}
        className="absolute inset-y-0 -left-1.5 z-20 w-3 cursor-col-resize after:absolute after:inset-y-0 after:left-1.5 after:w-px after:bg-transparent after:transition-colors hover:after:bg-brand focus-visible:after:bg-brand"
        onKeyDown={(e) => {
          const d = e.key === 'ArrowLeft' ? 32 : e.key === 'ArrowRight' ? -32 : 0;
          if (!d) return;
          e.preventDefault();
          setWidth((w) => clamp(w + d));
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          const startX = e.clientX;
          const startW = shown;
          const move = (ev: PointerEvent) => setWidth(clamp(startW + startX - ev.clientX));
          const up = (ev: PointerEvent) => {
            const w = clamp(startW + startX - ev.clientX);
            try {
              localStorage.setItem(READER_WIDTH, String(w));
            } catch {}
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
          };
          window.addEventListener('pointermove', move);
          window.addEventListener('pointerup', up);
        }}
      />
      {children}
    </div>
  );
}

/** How long changes must wait for the server before "Saving…" shows (so it doesn't flicker per stroke). */
const SAVING_AFTER_MS = 700;

/**
 * Whether the board is saved, like a document's save status. (Not a "Live" dot: that read as
 * broadcasting, or as a session being recorded.) Saved means the server has every change;
 * offline, changes are kept on this device and save when the connection is back.
 */
function SaveStatus({
  status,
  provider,
  canDraw,
}: {
  status: Status;
  provider: HocuspocusProvider | null;
  canDraw: boolean;
}) {
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!provider) return;
    let timer: number | undefined;
    const onUnsynced = ({ number }: { number: number }) => {
      window.clearTimeout(timer);
      if (number > 0) timer = window.setTimeout(() => setSaving(true), SAVING_AFTER_MS);
      else setSaving(false);
    };
    provider.on('unsyncedChanges', onUnsynced);
    return () => {
      provider.off('unsyncedChanges', onUnsynced);
      window.clearTimeout(timer);
    };
  }, [provider]);

  const [Icon, label, hint, tone] =
    status === 'connecting'
      ? [LoaderCircle, 'Connecting', 'Connecting to the board…', 'animate-spin']
      : status === 'offline'
        ? [
            CloudOff,
            'Offline',
            canDraw
              ? 'You’re offline. Your changes are kept on this device and save when you’re back.'
              : 'You’re offline. The board will catch up when you’re back.',
            'text-destructive',
          ]
        : !canDraw
          ? [CloudCheck, 'Connected', 'Connected. You see changes as they’re made.', 'text-brand']
          : saving
            ? [CloudUpload, 'Saving…', 'Saving your latest changes…', 'animate-pulse']
            : [
                CloudCheck,
                'Saved',
                'All changes saved. Everyone on the board sees them as you draw.',
                'text-brand',
              ];

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          role="status"
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border bg-card px-2.5 text-muted-foreground text-xs shadow-xs"
        >
          <Icon className={cn('size-4 shrink-0', tone)} aria-hidden />
          <span className="hidden sm:inline">{label}</span>
          <span className="sr-only sm:hidden">{label}</span>
        </span>
      </TooltipTrigger>
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  );
}

/**
 * Below this width the brand badge, our controls and Excalidraw's Library button don't fit in
 * one top row (a running session's timer would push "End" off the screen), so ours get a row of
 * their own. (The drawing tools live in our dock at the bottom.)
 */
const NARROW = '(max-width: 799px)';
const subscribeNarrow = (cb: () => void) => {
  const mq = window.matchMedia(NARROW);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
};
function useNarrow() {
  return useSyncExternalStore(
    subscribeNarrow,
    () => window.matchMedia(NARROW).matches,
    () => false,
  );
}

/**
 * Rendered inside Excalidraw, so it knows its phone layout. On phones the row sits on the left
 * (Excalidraw's own buttons are down the right); on narrow desktops on the right (the shape
 * properties panel opens on the left).
 */
/** The menu button where Excalidraw's was, top left (on phones it joins the top row instead). */
function DesktopMenu({ children }: { children: React.ReactNode }) {
  const device = useDevice();
  if (device.editor.isMobile) return null;
  return <div className="absolute top-4 left-4 z-10">{children}</div>;
}

function SecondRowControls({
  narrow,
  home,
  menu,
  children,
}: {
  narrow: boolean;
  home: string;
  menu: React.ReactNode;
  children: React.ReactNode;
}) {
  const device = useDevice();
  if (device.editor.isMobile)
    return (
      <div className="absolute top-3 left-3 z-10 flex items-center gap-2">
        {menu}
        <BoardMark home={home} />
        {children}
      </div>
    );
  if (narrow)
    return (
      <div className="absolute top-16 right-[calc(0.75rem+var(--sidebar-w,0px))] z-10 transition-[right]">
        {children}
      </div>
    );
  return null;
}

/** Shown to everyone but the host, when recording starts or when they arrive during one. */
function announceRecording(title: string) {
  toast.message(title, {
    id: 'recording',
    duration: 12_000,
    description:
      'The drawing, and the call’s sound while the host is on the call. Everyone on this board can watch it later.',
  });
}
