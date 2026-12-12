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
import {
  BookOpen,
  CloudCheck,
  CloudOff,
  CloudUpload,
  History,
  LoaderCircle,
  Megaphone,
  X,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import type { IndexeddbPersistence } from 'y-indexeddb';
import * as Y from 'yjs';
import { LogoMark, Wordmark } from '@/components/logo';
import { RoomReader } from '@/components/reader/reader';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { api } from '@/lib/api';
import { batched, FRAME_MS } from '@/lib/batch';
import { keepPreview } from '@/lib/board-preview';
import { BoardSync } from '@/lib/board-sync';
import { BoardCall } from '@/lib/call';
import { applyCanvasBackground } from '@/lib/canvas-background';
import { EMBED_SITES } from '@/lib/embeds';
import { env } from '@/lib/env';
import { libraryAdapter, nameThisTab } from '@/lib/library';
import { inviteToOwnBoard } from '@/lib/local/start';
import { keepLocally } from '@/lib/local-boards';
import { collaboratorsFrom, PresenceSync } from '@/lib/presence';
import { RoomFollow } from '@/lib/room-follow';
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
import { ShapesTrigger } from './shapes-trigger';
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
  /** Someone who joined from a link, with no account: after the call, invite them to start their own. */
  const invitedGuest = me.isGuest && !isOwner;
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
              ? initialBoard.kind === 'reading'
                ? 'You can mark the PDF now'
                : 'You can draw on the board now'
              : 'View-only for now',
          );
      }
      if (event.type === 'session.ended') {
        setSession((l) => (l?.id === event.sessionId ? null : l));
        if (!isOwner) toast.message('Recording stopped. Find it under Recordings.');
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
  }, [provider, awareness, me, isOwner, call, local, initialBoard.ownerName, initialBoard.kind]);

  // A reading room is named after its book.
  const boardName =
    isOwner || board.kind === 'reading' ? board.title : `${board.ownerName}’s board`;
  const home = me.isGuest ? '/' : '/dashboard';
  useEffect(() => {
    document.title = `${boardName} · Mentroo`;
  }, [boardName]);

  // Arriving while a session is being recorded: say so before anything else.
  useEffect(() => {
    if (!isOwner && initialBoard.activeSession) announceRecording('Recording is on');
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

  // The board's card picture on the dashboard, from anyone who can draw.
  useEffect(() => {
    if (!excalidraw || !excalidrawReady || !canDraw || !(synced || localReady)) return;
    return keepPreview(excalidraw, board.id);
  }, [excalidraw, excalidrawReady, canDraw, synced, localReady, board.id]);

  // A reading room has no canvas: Follow (and the host leading) work on the book's pages.
  const reading = board.kind === 'reading';
  const [follower, setFollower] = useState<RoomFollow | null>(null);
  useEffect(() => {
    if (!reading || !awareness) return;
    const f = new RoomFollow(awareness);
    setFollower(f);
    return () => {
      f.dispose();
      setFollower(null);
    };
  }, [reading, awareness]);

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

  async function startSession() {
    try {
      const l = await api.startSession(board.id);
      setSession({ id: l.id, startedAt: l.startedAt, endsAt: null });
      toast.message('Recording', {
        description:
          call?.snapshot.status === 'joined'
            ? 'Everything here and the call’s sound. Everyone can see that it’s on.'
            : 'Join the call to record its sound too. Everyone can see that it’s on.',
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
      toast.success('Invite link copied');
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
  };
  const menu = <BoardSheet {...boardActions} />;

  const controls = (
    <div className="flex items-center gap-2">
      <SaveStatus status={status} provider={provider} canDraw={canDraw} />
      <PeoplePanel
        board={board}
        meId={me.id}
        awareness={awareness}
        presence={presence ?? follower}
        onBoardChange={setBoard}
        onCopyInvite={copyInvite}
      />
      {reading ? (
        <>
          {follower && <FollowChip follower={follower} awareness={awareness} />}
          {isOwner && follower && <LeadButton follower={follower} />}
        </>
      ) : (
        isOwner && <PresentButton presence={presence} snapshot={presentation} />
      )}
      <SessionControls
        session={session}
        isOwner={isOwner}
        recording={recorder.recording}
        onStart={startSession}
        onEnd={endSession}
      />
      {reading && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Recordings"
              onClick={() => setPanel(true)}
            >
              <History />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Recordings</TooltipContent>
        </Tooltip>
      )}
    </div>
  );

  if (status === 'full')
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
        <h1 className="font-semibold text-xl">
          {board.kind === 'reading' ? 'This room is full' : 'This board is full'}
        </h1>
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
        <h1 className="font-semibold text-xl">
          {board.kind === 'reading'
            ? 'You’re no longer in this room'
            : 'You’re no longer on this board'}
        </h1>
        <p className="text-muted-foreground">
          It was deleted, or the host removed you. Ask them for a new invite link if you need it.
        </p>
      </div>
    );

  // Reading a book together: the book in place of a canvas.
  if (reading && doc && board.bookId)
    return (
      <div className="board-canvas fixed inset-0 flex flex-col">
        <div className="relative min-h-0 flex-1">
          {!synced && !localReady && (
            <div className="absolute inset-0 z-50 flex items-center justify-center bg-background/70">
              <Spinner className="size-6" />
            </div>
          )}
          <RoomReader
            roomId={board.id}
            bookId={board.bookId}
            doc={doc}
            meId={me.id}
            meName={me.displayName}
            isOwner={isOwner}
            canDraw={canDraw}
            awareness={awareness}
            follower={follower}
            mobile={narrow}
            controls={controls}
            onBack={() => router.push(me.isGuest ? '/' : '/dashboard/books')}
          />
          {call && (
            <CallDock
              call={call}
              recording={Boolean(session)}
              presenting={false}
              compact
              onLeave={invitedGuest ? inviteToOwnBoard : undefined}
            />
          )}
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
            <ShapesTrigger />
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
                  {!me.isGuest && (
                    <WelcomeScreen.Center.MenuItemLink
                      href="/dashboard/books"
                      icon={<BookOpen className="size-4" strokeWidth={1.75} />}
                    >
                      Your PDFs
                    </WelcomeScreen.Center.MenuItemLink>
                  )}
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
              onLeave={invitedGuest ? inviteToOwnBoard : undefined}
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
      </div>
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
      ? [LoaderCircle, 'Connecting', 'Connecting…', 'animate-spin']
      : status === 'offline'
        ? [
            CloudOff,
            'Offline',
            canDraw
              ? 'You’re offline. Your changes are kept on this device and save when you’re back.'
              : 'You’re offline. You’ll catch up when you’re back.',
            'text-destructive',
          ]
        : !canDraw
          ? [CloudCheck, 'Connected', 'Connected. You see changes as they’re made.', 'text-brand']
          : saving
            ? [CloudUpload, 'Saving…', 'Saving your latest changes…', 'animate-pulse']
            : [
                CloudCheck,
                'Saved',
                'All changes saved. Everyone sees them as they happen.',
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
      'What’s on screen, and the call’s sound while the host is on the call. Everyone here can watch it later.',
  });
}

function useFollowState(follower: RoomFollow) {
  return useSyncExternalStore(
    follower.subscribe,
    () => `${follower.followingId}:${follower.leaderId}:${follower.leading}`,
    () => '',
  );
}

/** Host, in a reading room: everyone turns pages with you (and joins you if they arrive late). */
function LeadButton({ follower }: { follower: RoomFollow }) {
  useFollowState(follower);
  const on = follower.leading;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant={on ? 'default' : 'outline'}
          size="sm"
          aria-pressed={on}
          onClick={() => follower.lead(!on)}
        >
          <Megaphone /> <span className="hidden md:inline">{on ? 'Leading' : 'Lead'}</span>
        </Button>
      </TooltipTrigger>
      <TooltipContent>{on ? 'Stop leading' : 'Everyone follows your page'}</TooltipContent>
    </Tooltip>
  );
}

/** Whose pages you're following, with a way to stop (and look around on your own). */
function FollowChip({
  follower,
  awareness,
}: {
  follower: RoomFollow;
  awareness: HocuspocusProvider['awareness'];
}) {
  useFollowState(follower);
  const id = follower.followingId;
  if (id === null) return null;
  const name =
    (awareness?.getStates().get(id) as Partial<Presence> | undefined)?.user?.name ?? 'someone';
  return (
    <span className="inline-flex h-8 items-center gap-1 rounded-full bg-brand-fill/15 pr-1 pl-3 text-xs">
      <span className="max-w-32 truncate">Following {name}</span>
      <button
        type="button"
        aria-label="Stop following"
        onClick={() => follower.follow(null)}
        className="rounded-full p-1 hover:bg-accent"
      >
        <X className="size-3.5" />
      </button>
    </span>
  );
}
