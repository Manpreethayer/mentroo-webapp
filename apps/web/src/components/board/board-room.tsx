'use client';

import '@excalidraw/excalidraw/index.css';
import {
  CaptureUpdateAction,
  Excalidraw,
  MainMenu,
  useDevice,
  WelcomeScreen,
} from '@excalidraw/excalidraw';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { type Board, type CollabEvent, colorFor, type Me, type Presence } from '@mentroo/shared';
import { ArrowLeft, History, LogIn, Moon, Sun } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import * as Y from 'yjs';
import { Spinner } from '@/components/ui/spinner';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { api } from '@/lib/api';
import { BoardSync } from '@/lib/board-sync';
import { BoardCall } from '@/lib/call';
import { env } from '@/lib/env';
import { collaboratorsFrom, PresenceSync } from '@/lib/presence';
import { accessToken } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import { ClaimBanner, GuestBanner, SavePrompt } from './banners';
import { CallDock } from './call-dock';
import { PeoplePanel } from './people-panel';
import { PresentBar, PresentButton, usePresence } from './present';
import { SessionControls } from './session-controls';
import { SessionsPanel } from './sessions-panel';
import { useSessionRecorder } from './use-session-recorder';

type Status = 'connecting' | 'live' | 'offline' | 'denied';

export function BoardRoom({ initialBoard, me }: { initialBoard: Board; me: Me }) {
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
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
  const isOwner = board.role === 'owner';
  const canDraw = isOwner || board.everyoneCanDraw;

  // One Yjs doc, provider and call per mount. Created and destroyed in the same effect, so
  // React's development double-mount gets a fresh, working connection.
  const [conn, setConn] = useState<{
    doc: Y.Doc;
    provider: HocuspocusProvider;
    call: BoardCall;
  } | null>(null);
  useEffect(() => {
    const doc = new Y.Doc();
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
    setConn({ doc, provider, call });
    return () => {
      call.leave();
      syncRef.current?.dispose();
      syncRef.current = null;
      provider.destroy();
      doc.destroy();
      setConn(null);
      setSynced(false);
    };
  }, [initialBoard.id]);
  const doc = conn?.doc ?? null;
  const provider = conn?.provider ?? null;
  const call = conn?.call ?? null;
  const awareness = provider?.awareness ?? null;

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
        s === 'denied'
          ? s
          : status === 'connected'
            ? 'live'
            : status === 'connecting'
              ? 'connecting'
              : 'offline',
      );
    const onSynced = () => setSynced(true);
    const onDenied = () => setStatus('denied');
    const onStateless = ({ payload }: { payload: string }) => {
      const event = JSON.parse(payload) as CollabEvent;
      if (event.type === 'session.started')
        setSession({ id: event.sessionId, startedAt: event.startedAt, endsAt: event.endsAt });
      if (event.type === 'board.removed') {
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
        if (!isOwner) toast.message('The session has ended. You can replay it from Sessions.');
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
  }, [provider, awareness, me, isOwner, call, initialBoard.ownerName]);

  // Canvas ↔ doc, once both are ready.
  useEffect(() => {
    if (!excalidraw || !synced || !doc || syncRef.current) return;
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
  }, [excalidraw, synced, doc, board.id]);

  // Other people on the canvas (cursors, laser, selections), and ours to them.
  useEffect(() => {
    if (!excalidraw || !awareness) return;
    const presence = new PresenceSync(excalidraw, awareness);
    setPresence(presence);
    const update = () =>
      excalidraw.updateScene({
        collaborators: collaboratorsFrom(awareness),
        captureUpdate: CaptureUpdateAction.NEVER,
      });
    awareness.on('change', update);
    update();
    return () => {
      awareness.off('change', update);
      presence.dispose();
      setPresence(null);
    };
  }, [excalidraw, awareness]);

  const hasSelection = useCallback(
    () => Object.values(excalidraw?.getAppState().selectedElementIds ?? {}).some(Boolean),
    [excalidraw],
  );

  const recorder = useSessionRecorder({ enabled: isOwner, session, call });

  async function startSession() {
    try {
      const l = await api.startSession(board.id);
      setSession({ id: l.id, startedAt: l.startedAt, endsAt: null });
      if (call?.snapshot.status !== 'joined')
        toast.message('Join the call to record the session’s audio.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not start the session.');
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
        toast.success('Session saved.', {
          action: {
            label: 'Watch replay',
            onClick: () => router.push(`/b/${board.id}/replay/${id}`),
          },
        });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not end the session.');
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
  const controls = (
    <div className="flex items-center gap-2">
      <ConnectionDot status={status} />
      <PeoplePanel
        board={board}
        meId={me.id}
        awareness={awareness}
        onBoardChange={setBoard}
        onCopyInvite={copyInvite}
      />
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

  if (status === 'denied')
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
        <h1 className="font-semibold text-xl">You’re no longer on this board</h1>
        <p className="text-muted-foreground">Ask the board’s owner for a new invite link.</p>
      </div>
    );

  return (
    <div className="board-canvas fixed inset-0 flex flex-col">
      {isOwner && me.isGuest && <GuestBanner expiresAt={board.expiresAt} boardId={board.id} />}
      {isOwner && !me.isGuest && !board.saved && (
        <ClaimBanner boardId={board.id} onClaimed={setBoard} />
      )}
      <div className="relative min-h-0 flex-1">
        {!synced && (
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
          renderTopRightUI={(isMobile) => (isMobile || narrow ? null : controls)}
        >
          <SecondRowControls narrow={narrow}>{controls}</SecondRowControls>
          <MainMenu>
            <MainMenu.Item
              icon={<ArrowLeft size={16} />}
              onSelect={() => router.push(me.isGuest ? '/' : '/dashboard')}
            >
              {me.isGuest ? 'Home' : 'My boards'}
            </MainMenu.Item>
            <MainMenu.Item icon={<History size={16} />} onSelect={() => setPanel(true)}>
              Sessions and replays
            </MainMenu.Item>
            {me.isGuest && isOwner && (
              <MainMenu.Item
                icon={<LogIn size={16} />}
                onSelect={() => router.push(`/login?next=${encodeURIComponent(`/b/${board.id}`)}`)}
              >
                Sign in to keep this board
              </MainMenu.Item>
            )}
            <MainMenu.Separator />
            <MainMenu.DefaultItems.SaveAsImage />
            <MainMenu.DefaultItems.ClearCanvas />
            <MainMenu.Item
              icon={dark ? <Sun size={16} /> : <Moon size={16} />}
              onSelect={() => setTheme(dark ? 'light' : 'dark')}
            >
              {dark ? 'Light mode' : 'Dark mode'}
            </MainMenu.Item>
            <MainMenu.DefaultItems.ChangeCanvasBackground />
            <MainMenu.Separator />
            <MainMenu.DefaultItems.Help />
          </MainMenu>
          <WelcomeScreen>
            <WelcomeScreen.Center>
              <WelcomeScreen.Center.Heading>
                {isOwner ? `${board.title}` : `${board.ownerName}’s board`}
              </WelcomeScreen.Center.Heading>
              <WelcomeScreen.Center.Menu>
                <WelcomeScreen.Center.MenuItemHelp />
              </WelcomeScreen.Center.Menu>
            </WelcomeScreen.Center>
            <WelcomeScreen.Hints.ToolbarHint />
            <WelcomeScreen.Hints.MenuHint />
          </WelcomeScreen>
        </Excalidraw>
        {call && <CallDock call={call} />}
        <PresentBar presence={presence} snapshot={presentation} hasSelection={hasSelection} />
        {panel && (
          <SessionsPanel
            boardId={board.id}
            isGuestOwner={me.isGuest && isOwner}
            onClose={() => setPanel(false)}
          />
        )}
        {savePrompt && <SavePrompt boardId={board.id} onClose={() => setSavePrompt(null)} />}
      </div>
    </div>
  );
}

function ConnectionDot({ status }: { status: Status }) {
  const label =
    status === 'live'
      ? 'Connected. Changes save as you draw.'
      : status === 'connecting'
        ? 'Connecting…'
        : 'Offline. Your changes will sync when you’re back.';
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex h-9 items-center gap-1.5 rounded-lg border bg-card px-2.5 text-muted-foreground text-xs shadow-xs">
          <span
            className={cn(
              'size-2 rounded-full',
              status === 'live' && 'bg-success',
              status === 'connecting' && 'animate-pulse bg-highlight',
              status === 'offline' && 'bg-destructive',
            )}
          />
          <span className="hidden sm:inline">
            {status === 'live' ? 'Live' : status === 'connecting' ? 'Connecting' : 'Offline'}
          </span>
        </span>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * Below this width Excalidraw's toolbar and our controls don't fit in one row (and a running
 * session's timer would push "End" off the screen), so ours get a row of their own.
 */
const NARROW = '(max-width: 1279px)';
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
function SecondRowControls({ narrow, children }: { narrow: boolean; children: React.ReactNode }) {
  const device = useDevice();
  if (device.editor.isMobile) return <div className="absolute top-16 left-3 z-10">{children}</div>;
  if (narrow) return <div className="absolute top-16 right-3 z-10">{children}</div>;
  return null;
}
