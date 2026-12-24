'use client';

import { CaptureUpdateAction, useDevice } from '@excalidraw/excalidraw';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import type { Me } from '@mentroo/shared';
import { FEATURES } from '@mentroo/shared/constants';
import {
  CircleHelp,
  CopyPlus,
  Eraser,
  History,
  ImageDown,
  LogIn,
  PanelLeft,
  PenLine,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Fragment, useState } from 'react';
import { CollectionSwitcher } from '@/components/app/collection-switcher';
import { CopyDialog } from '@/components/app/copy-dialog';
import { NewBoardDialog } from '@/components/app/new-board-dialog';
import { SearchDialog } from '@/components/app/search-dialog';
import { NavButton, NavHeading, SidebarContent } from '@/components/app/sidebar';
import { LogoMark, Wordmark } from '@/components/logo';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { startDeviceBoard } from '@/lib/local/start';
import { cn } from '@/lib/utils';
import { useMenuAction } from './use-menu-action';

interface BoardActionProps {
  copySource?: { id: string; title: string };
  me: Me;
  boardId: string;
  collection?: { id: string; title: string } | null;
  isOwner: boolean;
  excalidraw: ExcalidrawImperativeAPI | null;
  onSessions: () => void;
}

interface BoardAction {
  key: string;
  icon: React.ReactNode;
  label: string;
  run: () => void;
  destructive?: boolean;
}

/** What you can do with the board you're on, and the dialog Clear board needs. */
function useBoardActions({
  copySource,
  me,
  boardId,
  isOwner,
  excalidraw,
  onSessions,
}: BoardActionProps) {
  const router = useRouter();
  const [copying, setCopying] = useState(false);
  const [clearing, setClearing] = useState(false);

  const openDialog = (name: 'imageExport' | 'help') =>
    excalidraw?.updateScene({
      appState: { openDialog: { name } },
      captureUpdate: CaptureUpdateAction.NEVER,
    });

  /** Delete everything on the board, as one step the host can undo. */
  const clearBoard = () => {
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

  const actions: BoardAction[] = [
    ...(copySource && !(isOwner && me.isGuest)
      ? [
          {
            key: 'copy',
            icon: <CopyPlus />,
            label: isOwner ? 'Duplicate board' : 'Clone board',
            run: () => setCopying(true),
          },
        ]
      : []),
    ...(FEATURES.recordings
      ? [{ key: 'sessions', icon: <History />, label: 'Recordings', run: onSessions }]
      : []),
    {
      key: 'export',
      icon: <ImageDown />,
      label: 'Export',
      run: () => openDialog('imageExport'),
    },
    // Only the host can wipe the board.
    ...(isOwner
      ? [
          {
            key: 'clear',
            icon: <Eraser />,
            label: 'Clear',
            run: () => setClearing(true),
            destructive: true,
          },
        ]
      : []),
    {
      key: 'help',
      icon: <CircleHelp />,
      label: 'Help',
      run: () => openDialog('help'),
    },
    // Joined from someone's link: a board of their own is one click away.
    ...(me.isGuest && !isOwner
      ? [
          {
            key: 'own-board',
            icon: <PenLine />,
            label: 'Start your own board',
            run: () => void startDeviceBoard(),
          },
        ]
      : []),
    ...(me.isGuest && isOwner
      ? [
          {
            key: 'sign-in',
            icon: <LogIn />,
            label: 'Sign in',
            run: () => router.push(`/login?next=${encodeURIComponent(`/b/${boardId}`)}`),
          },
        ]
      : []),
  ];

  const dialogs = (
    <>
      {copying && copySource && (
        <CopyDialog
          source={copySource}
          clone={!isOwner}
          guest={me.isGuest}
          close={() => setCopying(false)}
        />
      )}
      <AlertDialog open={clearing} onOpenChange={setClearing}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear the board?</AlertDialogTitle>
            <AlertDialogDescription>
              Everything on it is removed for everyone. You can undo it straight after (Ctrl/⌘+Z).
              {FEATURES.recordings && ' Earlier recordings keep what was drawn.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={clearBoard}>
              Clear board
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );

  return { actions, dialogs };
}

/**
 * The board's own menu, opened from its name in the top-left badge (as a file name opens a
 * file's menu): recordings, export, clear, help.
 */
export function BoardMenu({
  children,
  ...props
}: BoardActionProps & { children: React.ReactNode }) {
  const { actions, dialogs } = useBoardActions(props);
  const menu = useMenuAction();
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          className="w-60"
          onCloseAutoFocus={menu.onCloseAutoFocus}
        >
          {actions.map((a) => (
            <Fragment key={a.key}>
              {a.key === 'help' && <DropdownMenuSeparator />}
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
 * Mentroo's sidebar on a board, as a sheet over the canvas: everywhere else you can go. The
 * board's own actions live in its menu (BoardMenu); on phones, where there's no badge to open
 * it from, the sheet lists them too.
 */
export function BoardSheet({
  className,
  ...props
}: BoardActionProps & {
  className?: string;
}) {
  const { me } = props;
  const mobile = useDevice().editor.isMobile;
  const { actions, dialogs } = useBoardActions(props);
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [searching, setSearching] = useState(false);

  /** Run after the sheet has closed, so focus and dialogs land on the board. */
  const then = (fn: () => void) => () => {
    setOpen(false);
    window.setTimeout(fn, 150);
  };

  return (
    <>
      <Button
        variant="outline"
        size="icon"
        aria-label="Open sidebar"
        title="Sidebar"
        onClick={() => setOpen(true)}
        className={cn('pointer-events-auto rounded-lg', className)}
      >
        <PanelLeft />
      </Button>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="p-0 data-[side=left]:w-72" showCloseButton={false}>
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <SidebarContent
            me={me}
            showAppNavigation={!me.isGuest}
            onNewBoard={then(() => setCreating(true))}
            onSearch={then(() => setSearching(true))}
            onNavigate={() => setOpen(false)}
            searchShortcut={false}
            header={
              <div className="mb-2 flex items-center gap-2 px-1.5 py-1">
                <Link
                  href={me.isGuest ? '/' : props.isOwner ? '/dashboard' : '/dashboard/shared'}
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
            {props.collection && (
              <CollectionSwitcher {...props.collection} current={props.boardId} />
            )}
            {(mobile || me.isGuest) && (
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
                {!me.isGuest && <NavHeading>Mentroo</NavHeading>}
              </>
            )}
          </SidebarContent>
        </SheetContent>
      </Sheet>

      {dialogs}
      <NewBoardDialog open={creating} onOpenChange={setCreating} signedIn={!me.isGuest} />
      <SearchDialog open={searching} onOpenChange={setSearching} signedIn={!me.isGuest} />
    </>
  );
}
