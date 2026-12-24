'use client';

import { FEATURES } from '@mentroo/shared/constants';
import '@excalidraw/excalidraw/index.css';
import { CaptureUpdateAction, Excalidraw, useDevice, WelcomeScreen } from '@excalidraw/excalidraw';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import {
  CircleHelp,
  CopyPlus,
  Eraser,
  FileText,
  HardDrive,
  ImageDown,
  LayoutGrid,
  PanelLeft,
  Pencil,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useTheme } from 'next-themes';
import { Fragment, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { IndexeddbPersistence } from 'y-indexeddb';
import * as Y from 'yjs';
import { CollectionSwitcher } from '@/components/app/collection-switcher';
import { CopyDialog } from '@/components/app/copy-dialog';
import { NewBoardDialog } from '@/components/app/new-board-dialog';
import { SearchDialog } from '@/components/app/search-dialog';
import { NavButton, NavHeading, SidebarContent } from '@/components/app/sidebar';
import { BoardBrand } from '@/components/board/board-brand';
import { ShapesTrigger } from '@/components/board/shapes-trigger';
import { ToolDock } from '@/components/board/tool-dock';
import { useMenuAction } from '@/components/board/use-menu-action';
import { LogoMark, Wordmark } from '@/components/logo';
import { StorageStatus } from '@/components/storage-badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { Spinner } from '@/components/ui/spinner';
import { useMe } from '@/hooks/use-me';
import { keepPreview } from '@/lib/board-preview';
import { BoardSync } from '@/lib/board-sync';
import { applyCanvasBackground } from '@/lib/canvas-background';
import { collectionPath } from '@/lib/collections';
import { EMBED_SITES } from '@/lib/embeds';
import {
  type LocalBoard as Board,
  boardFiles,
  deleteBoard,
  getBoard,
  localDocName,
  markBoardOpened,
  onLocalChange,
  updateBoard,
} from '@/lib/local/store';
import { leaveIfMoved } from './account';
import { ConfirmDialog, NameDialog, SignInToShare } from './dialogs';
import { warmOfflineCache } from './offline';
import { useOpenPdf } from './open-pdf';

const HOME = '/dashboard';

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
  const pdf = useOpenPdf();
  useEffect(() => warmOfflineCache(), []);

  useEffect(() => {
    getBoard(id).then(
      (b) => (!b && leaveIfMoved('board', id) ? undefined : setBoard(b ?? 'missing')),
      () => setBoard('missing'),
    );
    void markBoardOpened(id).catch(() => {});
    // Moved into the account from another tab: follow it there.
    return onLocalChange(() => {
      void getBoard(id).then((b) => {
        if (!b) return leaveIfMoved('board', id);
        setBoard((previous) =>
          previous &&
          previous !== 'missing' &&
          (previous.title !== b.title || previous.collectionId !== b.collectionId)
            ? b
            : previous,
        );
      });
    });
  }, [id]);
  const home =
    board && board !== 'missing' && board.collectionId
      ? collectionPath(board.collectionId, true)
      : HOME;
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
      sync.current?.flush();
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
    const notice = `device-images-${id}`;
    const s = new BoardSync(doc, excalidraw, boardFiles(id), (images) => {
      if (!images.failed && !images.downloadFailed) {
        toast.dismiss(notice);
        return;
      }
      toast.error(
        images.failed ? 'Image not saved. Free up space and retry.' : 'Image could not be opened.',
        {
          id: notice,
          duration: Infinity,
          action: { label: 'Retry', onClick: () => s.images.retry() },
        },
      );
    });
    sync.current = s;
    s.loadInitial();
    const stopPreview = keepPreview(excalidraw, id, (image) =>
      updateBoard(id, { preview: image ?? undefined }),
    );
    const flush = () => s.flush();
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', flush);
    return () => {
      toast.dismiss(notice);
      document.removeEventListener('visibilitychange', flush);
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
          <a href={HOME}>Your boards</a>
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
        renderTopRightUI={(isMobile) => (isMobile ? null : <Controls id={id} />)}
      >
        <BoardBrand
          title={title}
          home={home}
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
        <MobileControls id={id} title={title} home={home} />
        <ShapesTrigger />
        {board && (
          <DeviceSheet
            board={board}
            excalidraw={ready ? excalidraw : null}
            onRenamed={(t) => setBoard({ ...board, title: t })}
          />
        )}
        <WelcomeScreen>
          <WelcomeScreen.Center>
            <WelcomeScreen.Center.Logo>
              <span className="flex items-center gap-2.5 text-foreground">
                <LogoMark className="size-10" />
                <Wordmark className="text-3xl" />
              </span>
            </WelcomeScreen.Center.Logo>
            <WelcomeScreen.Center.Heading>
              Saved on this device as you draw.
            </WelcomeScreen.Center.Heading>
            <WelcomeScreen.Center.Menu>
              <WelcomeScreen.Center.MenuItem
                onSelect={() => excalidraw?.setActiveTool({ type: 'freedraw' })}
                icon={<Pencil className="size-4" strokeWidth={1.75} />}
              >
                Draw with pen
              </WelcomeScreen.Center.MenuItem>
              {FEATURES.books && (
                <WelcomeScreen.Center.MenuItem
                  onSelect={pdf.pick}
                  icon={<FileText className="size-4" strokeWidth={1.75} />}
                >
                  Read a PDF
                </WelcomeScreen.Center.MenuItem>
              )}
              <WelcomeScreen.Center.MenuItemLink
                href={HOME}
                icon={<LayoutGrid className="size-4" strokeWidth={1.75} />}
              >
                {FEATURES.books ? 'Your boards and PDFs' : 'Your boards'}
              </WelcomeScreen.Center.MenuItemLink>
              <WelcomeScreen.Center.MenuItemHelp />
            </WelcomeScreen.Center.Menu>
          </WelcomeScreen.Center>
        </WelcomeScreen>
      </Excalidraw>
      {FEATURES.books && pdf.input}
    </div>
  );
}

/** "On this device", and Share (which needs an account). */
function Controls({ id }: { id: string }) {
  const [sharing, setSharing] = useState(false);
  return (
    <div className="flex w-max shrink-0 items-center gap-2">
      <StorageStatus
        state="device"
        icon={HardDrive}
        label="On this device"
        hint="Saved only in this browser. Back up your boards before clearing site data."
      />
      <Button
        className="h-11 rounded-xl px-3 max-sm:size-11 sm:h-9"
        aria-label="Share"
        onClick={() => setSharing(true)}
      >
        <Share2 /> <span className="hidden sm:inline">Share</span>
      </Button>
      <SignInToShare open={sharing} onOpenChange={setSharing} what="board" id={id} />
    </div>
  );
}

function MobileControls({ id, title, home }: { id: string; title: string; home: string }) {
  const device = useDevice();
  if (!device.editor.isMobile) return null;
  return (
    <div className="pointer-events-none absolute top-3 right-3 left-16 z-10 flex items-center justify-between gap-2">
      <Link
        href={home}
        aria-label={`Your boards, currently on ${title}`}
        className="pointer-events-auto flex h-11 min-w-0 items-center gap-2 rounded-xl border bg-card px-2 shadow-xs"
      >
        <LogoMark className="size-6" />
        <span className="truncate font-medium text-foreground text-sm">{title}</span>
      </Link>
      <div className="pointer-events-auto">
        <Controls id={id} />
      </div>
    </div>
  );
}

/** What you can do with this board: rename, export, clear, help, delete, and their dialogs. */
function useBoardActions({
  board,
  excalidraw,
  onRenamed,
}: {
  board: Board;
  excalidraw: ExcalidrawImperativeAPI | null;
  onRenamed: (title: string) => void;
}) {
  const [copying, setCopying] = useState(false);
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
  const actions = [
    { key: 'duplicate', icon: <CopyPlus />, label: 'Duplicate board', run: () => setCopying(true) },
    { key: 'rename', icon: <Pencil />, label: 'Rename', run: () => setRenaming(true) },
    { key: 'export', icon: <ImageDown />, label: 'Export', run: () => open('imageExport') },
    { key: 'clear', icon: <Eraser />, label: 'Clear', run: () => setClearing(true) },
    { key: 'help', icon: <CircleHelp />, label: 'Help', run: () => open('help') },
    {
      key: 'delete',
      icon: <Trash2 />,
      label: 'Delete permanently',
      run: () => setDeleting(true),
      destructive: true,
    },
  ];
  const dialogs = (
    <>
      {copying && <CopyDialog source={board} device close={() => setCopying(false)} />}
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
        message="This board is saved only in this browser. You won’t be able to restore it from Deleted."
        action="Delete permanently"
        onConfirm={async () => {
          await deleteBoard(board.id);
          window.location.assign(HOME);
        }}
      />
    </>
  );
  return { actions, dialogs };
}

/** The board's own menu, from its name: rename, export, help, clear, delete. */
function BoardMenu({
  children,
  ...props
}: Parameters<typeof useBoardActions>[0] & { children: React.ReactNode }) {
  const { actions, dialogs } = useBoardActions(props);
  const menu = useMenuAction();
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          className="min-w-44"
          onCloseAutoFocus={menu.onCloseAutoFocus}
        >
          {actions.map((a) => (
            <Fragment key={a.key}>
              {a.destructive && <DropdownMenuSeparator />}
              <DropdownMenuItem
                variant={a.destructive ? 'destructive' : 'default'}
                onSelect={() => menu.select(a.run)}
              >
                {a.icon} {a.label}
              </DropdownMenuItem>
            </Fragment>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {dialogs}
    </>
  );
}

/**
 * Mentroo's sidebar on a device board, as on account boards: Boards, Library (your PDFs),
 * Recent and the rest, from a button at the top left. On phones, where there's no name badge to
 * open the board's menu from, the sheet lists the board's actions too.
 */
function DeviceSheet(props: Parameters<typeof useBoardActions>[0]) {
  const { me } = useMe();
  const mobile = useDevice().editor.isMobile;
  const { actions, dialogs } = useBoardActions(props);
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [searching, setSearching] = useState(false);
  const signedIn = Boolean(me && !me.isGuest);

  /** Run after the sheet has closed, so focus and dialogs land on the board. */
  const then = (fn: () => void) => () => {
    setOpen(false);
    window.setTimeout(fn, 150);
  };

  return (
    <>
      <div className={mobile ? 'absolute top-3 left-3 z-10' : 'absolute top-4 left-4 z-10'}>
        <Button
          variant="outline"
          size="icon"
          aria-label="Open sidebar"
          title={FEATURES.books ? 'Your boards and PDFs' : 'Your boards'}
          onClick={() => setOpen(true)}
          className="pointer-events-auto rounded-xl bg-card max-md:size-10"
        >
          <PanelLeft />
        </Button>
      </div>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="p-0 data-[side=left]:w-72" showCloseButton={false}>
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <SidebarContent
            me={me}
            currentHref={`/local/board?id=${props.board.id}`}
            onNewBoard={then(() => setCreating(true))}
            onSearch={then(() => setSearching(true))}
            onNavigate={() => setOpen(false)}
            searchShortcut={false}
            header={
              <div className="mb-2 flex items-center gap-2 px-1.5 py-1">
                <Link
                  href={HOME}
                  className="flex items-center gap-2"
                  onClick={() => setOpen(false)}
                >
                  <LogoMark className="size-6" />
                  <Wordmark className="text-base" />
                </Link>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="ml-auto"
                  aria-label="Close menu"
                  onClick={() => setOpen(false)}
                >
                  <X />
                </Button>
              </div>
            }
          >
            {props.board.collectionId && (
              <CollectionSwitcher device id={props.board.collectionId} current={props.board.id} />
            )}
            {mobile && (
              <>
                <NavHeading>This board</NavHeading>
                {actions.map((a) => (
                  <NavButton
                    key={a.key}
                    icon={a.icon}
                    destructive={a.destructive}
                    onClick={then(a.run)}
                  >
                    {a.label}
                  </NavButton>
                ))}
                <NavHeading>Mentroo</NavHeading>
              </>
            )}
          </SidebarContent>
        </SheetContent>
      </Sheet>
      {dialogs}
      <NewBoardDialog open={creating} onOpenChange={setCreating} signedIn={signedIn} />
      <SearchDialog open={searching} onOpenChange={setSearching} signedIn={signedIn} />
    </>
  );
}
