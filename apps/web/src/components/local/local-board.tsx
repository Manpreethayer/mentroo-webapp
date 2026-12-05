'use client';

import '@excalidraw/excalidraw/index.css';
import { CaptureUpdateAction, Excalidraw, useDevice, WelcomeScreen } from '@excalidraw/excalidraw';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { CircleHelp, Eraser, HardDrive, ImageDown, Pencil, Share2, Trash2 } from 'lucide-react';
import { useTheme } from 'next-themes';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { IndexeddbPersistence } from 'y-indexeddb';
import * as Y from 'yjs';
import { BoardBrand } from '@/components/board/board-brand';
import { ToolDock } from '@/components/board/tool-dock';
import { LogoMark, Wordmark } from '@/components/logo';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Spinner } from '@/components/ui/spinner';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { keepPreview } from '@/lib/board-preview';
import { BoardSync } from '@/lib/board-sync';
import { applyCanvasBackground } from '@/lib/canvas-background';
import { EMBED_SITES } from '@/lib/embeds';
import {
  type LocalBoard as Board,
  boardFiles,
  deleteBoard,
  getBoard,
  localDocName,
  updateBoard,
} from '@/lib/local/store';
import { ConfirmDialog, NameDialog, SignInToShare } from './dialogs';

const HOME = '/local';

/**
 * A drawing board kept on this device: the same canvas and tools, saved in this browser as you
 * draw, working offline. No account, no server. Sharing needs an account.
 */
export function LocalBoard({ id }: { id: string }) {
  const { resolvedTheme } = useTheme();
  const dark = resolvedTheme === 'dark';
  const [board, setBoard] = useState<Board | null | 'missing'>(null);
  const [excalidraw, setExcalidraw] = useState<ExcalidrawImperativeAPI | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    getBoard(id).then(
      (b) => setBoard(b ?? 'missing'),
      () => setBoard('missing'),
    );
  }, [id]);
  const title = board && board !== 'missing' ? board.title : '';
  useEffect(() => {
    if (title) document.title = `${title} · Mentroo`;
  }, [title]);

  // The drawing, saved in this browser.
  const [doc, setDoc] = useState<Y.Doc | null>(null);
  useEffect(() => {
    const d = new Y.Doc();
    const local = new IndexeddbPersistence(localDocName('board', id), d);
    let cancelled = false;
    void local.whenSynced.then(() => !cancelled && setDoc(d));
    // "Last edited", for the list of boards on this device.
    let timer: ReturnType<typeof setTimeout>;
    const touched = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void updateBoard(id, {}), 2000);
    };
    d.on('update', touched);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      d.off('update', touched);
      void local.destroy();
      d.destroy();
      setDoc(null);
    };
  }, [id]);

  // Excalidraw hands over its API before it has loaded its (empty) scene: wait for that.
  useEffect(() => {
    if (!excalidraw) return;
    let t: ReturnType<typeof setTimeout>;
    const check = () => {
      if (excalidraw.getAppState().isLoading) t = setTimeout(check, 20);
      else setReady(true);
    };
    check();
    return () => {
      clearTimeout(t);
      setReady(false);
    };
  }, [excalidraw]);

  useEffect(() => {
    if (excalidraw && ready) applyCanvasBackground(excalidraw, dark);
  }, [excalidraw, ready, dark]);

  const sync = useRef<BoardSync | null>(null);
  useEffect(() => {
    if (!excalidraw || !ready || !doc) return;
    const s = new BoardSync(doc, excalidraw, boardFiles(id), () =>
      toast.error('An image could not be saved on this device.'),
    );
    sync.current = s;
    s.loadInitial();
    const stopPreview = keepPreview(excalidraw, id, (image) => updateBoard(id, { preview: image }));
    const flush = () => s.flush();
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      stopPreview();
      s.flush();
      s.dispose();
      sync.current = null;
    };
  }, [excalidraw, ready, doc, id]);

  if (board === 'missing')
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <h1 className="font-semibold text-xl">This board isn’t on this device</h1>
        <p className="max-w-sm text-muted-foreground">
          Boards made without an account are kept in the browser they were made in.
        </p>
        <Button asChild>
          <a href={HOME}>Your boards and books</a>
        </Button>
      </div>
    );

  return (
    <div className="board-canvas fixed inset-0">
      {(!doc || !board) && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-background/70">
          <Spinner className="size-6" />
        </div>
      )}
      <Excalidraw
        excalidrawAPI={setExcalidraw}
        theme={dark ? 'dark' : 'light'}
        onChange={(elements, _state, files) => sync.current?.onLocalChange(elements, files)}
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
        name={title || 'Board'}
        renderTopRightUI={(isMobile) => (isMobile ? null : <Controls />)}
      >
        <BoardBrand
          title={title}
          home={HOME}
          menu={(trigger) =>
            board && (
              <BoardMenu
                board={board}
                excalidraw={ready ? excalidraw : null}
                onRenamed={(t) => setBoard({ ...board, title: t })}
              >
                {trigger}
              </BoardMenu>
            )
          }
        />
        <ToolDock excalidraw={ready ? excalidraw : null} canDraw dark={dark} />
        <MobileControls />
        <WelcomeScreen>
          <WelcomeScreen.Center>
            <WelcomeScreen.Center.Logo>
              <span className="flex items-center gap-2.5 text-foreground">
                <LogoMark className="size-10" />
                <Wordmark className="text-3xl" />
              </span>
            </WelcomeScreen.Center.Logo>
            <WelcomeScreen.Center.Heading>
              Saved on this device as you draw. Works offline.
            </WelcomeScreen.Center.Heading>
            <WelcomeScreen.Center.Menu>
              <WelcomeScreen.Center.MenuItemHelp />
            </WelcomeScreen.Center.Menu>
          </WelcomeScreen.Center>
        </WelcomeScreen>
      </Excalidraw>
    </div>
  );
}

/** "On this device", and Share (which needs an account). */
function Controls() {
  const [sharing, setSharing] = useState(false);
  return (
    <div className="flex items-center gap-2">
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex h-9 items-center gap-1.5 rounded-lg border bg-card px-2.5 text-muted-foreground text-xs shadow-xs">
            <HardDrive className="size-4 text-brand" aria-hidden />
            <span className="hidden sm:inline">On this device</span>
          </span>
        </TooltipTrigger>
        <TooltipContent>Saved in this browser only. Private, and works offline.</TooltipContent>
      </Tooltip>
      <Button className="rounded-lg" onClick={() => setSharing(true)}>
        <Share2 /> <span className="hidden sm:inline">Share</span>
      </Button>
      <SignInToShare open={sharing} onOpenChange={setSharing} what="board" />
    </div>
  );
}

function MobileControls() {
  const device = useDevice();
  if (!device.editor.isMobile) return null;
  return (
    <div className="absolute top-3 right-3 z-10">
      <Controls />
    </div>
  );
}

/** The board's own menu, from its name: rename, export, help, clear, delete. */
function BoardMenu({
  board,
  excalidraw,
  onRenamed,
  children,
}: {
  board: Board;
  excalidraw: ExcalidrawImperativeAPI | null;
  onRenamed: (title: string) => void;
  children: React.ReactNode;
}) {
  const [renaming, setRenaming] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const open = (name: 'imageExport' | 'help') =>
    excalidraw?.updateScene({
      appState: { openDialog: { name } },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  const clear = () => {
    if (!excalidraw) return;
    const elements = excalidraw.getSceneElementsIncludingDeleted().map((el) =>
      el.isDeleted
        ? el
        : ({
            ...el,
            isDeleted: true,
            version: el.version + 1,
            versionNonce: Math.floor(Math.random() * 2 ** 31),
            updated: Date.now(),
          } as ExcalidrawElement),
    );
    excalidraw.updateScene({ elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
  };
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-44">
          <DropdownMenuItem onSelect={() => setRenaming(true)}>
            <Pencil /> Rename
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => open('imageExport')}>
            <ImageDown /> Export
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setClearing(true)}>
            <Eraser /> Clear
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => open('help')}>
            <CircleHelp /> Help
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(true)}>
            <Trash2 /> Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <NameDialog
        open={renaming}
        onOpenChange={setRenaming}
        title="Rename board"
        value={board.title}
        onSave={async (t) => {
          await updateBoard(board.id, { title: t });
          onRenamed(t);
        }}
      />
      <ConfirmDialog
        open={clearing}
        onOpenChange={setClearing}
        title="Clear the board?"
        message="Everything on it is removed. You can undo it straight after (Ctrl/⌘+Z)."
        action="Clear"
        onConfirm={clear}
      />
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={`Delete “${board.title}”?`}
        message="It’s erased from this device. This can’t be undone."
        action="Delete"
        onConfirm={async () => {
          await deleteBoard(board.id);
          window.location.assign(HOME);
        }}
      />
    </>
  );
}
