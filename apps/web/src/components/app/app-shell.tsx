'use client';

import type { Me } from '@mentroo/shared';
import { PanelLeft, Search } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { createContext, useContext, useEffect, useState } from 'react';
import { warmOfflineCache } from '@/components/local/offline';
import { LogoMark, Wordmark } from '@/components/logo';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { Spinner } from '@/components/ui/spinner';
import { useMe } from '@/hooks/use-me';
import { useSessionChanged } from '@/hooks/use-session-changed';
import type { Folder } from '@/lib/collections';
import { NewBoardDialog } from './new-board-dialog';
import { SearchDialog } from './search-dialog';
import { SidebarContent } from './sidebar';

const MeContext = createContext<Me | null>(null);

/**
 * The signed-in account inside the app shell, or null: signed out (or a guest), the app works
 * with what's on this device, and what needs the cloud asks you to sign in.
 */
export function useAccount() {
  const me = useContext(MeContext);
  return me && !me.isGuest ? me : null;
}

const Destination = createContext<(folder?: Folder) => void>(() => {});
export const useBoardDestination = () => useContext(Destination);
const ShellActions = createContext<{ newBoard: () => void }>({ newBoard: () => {} });
/** Open the New board dialog (empty states use it). */
export const useNewBoard = () => useContext(ShellActions).newBoard;

/** Let editors handle their own shortcuts first (e.g. linking selected text). */
export function useSearchShortcut(open: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        open();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
}

/**
 * The app around its pages, signed in or not: the sidebar on the left (a sheet on phones), the
 * page on the right. Works offline (the service worker keeps it).
 */
export function AppShell({ children }: { children: React.ReactNode }) {
  const { me, loading } = useMe();
  const changed = useSessionChanged(me?.id);
  const pathname = usePathname();
  const [sheet, setSheet] = useState(false);
  const [folder, setFolder] = useState<Folder>();
  const [creating, setCreating] = useState(false);
  const [searching, setSearching] = useState(false);
  useSearchShortcut(() => setSearching(true));

  // A page change closes the phone sheet.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on navigation
  useEffect(() => setSheet(false), [pathname]);

  // Fetch what the device's boards and PDFs need, so they open offline from now on.
  useEffect(() => warmOfflineCache(), []);

  if (changed)
    return (
      <div className="grid h-full place-content-center justify-items-center gap-4 p-4 text-center">
        <p>Your session has changed.</p>
        <Button asChild className="h-11">
          <a href="/dashboard">Open dashboard</a>
        </Button>
      </div>
    );

  if (loading)
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner className="size-6" />
      </div>
    );

  const sidebar = (
    <SidebarContent
      me={me}
      onNewBoard={() => {
        setSheet(false);
        setCreating(true);
      }}
      onSearch={() => {
        setSheet(false);
        setSearching(true);
      }}
      onNavigate={() => setSheet(false)}
    />
  );

  return (
    <MeContext.Provider value={me}>
      <Destination.Provider value={setFolder}>
        <ShellActions.Provider value={{ newBoard: () => setCreating(true) }}>
          <div className="flex h-full">
            <aside className="hidden w-64 shrink-0 border-r bg-card md:block">{sidebar}</aside>
            <div className="flex min-w-0 flex-1 flex-col">
              <header className="flex h-16 shrink-0 items-center gap-2 border-b bg-card px-3 md:hidden">
                <Button
                  variant="ghost"
                  size="icon-lg"
                  aria-label="Open sidebar"
                  onClick={() => setSheet(true)}
                >
                  <PanelLeft />
                </Button>
                <Link href="/dashboard" className="flex items-center gap-2">
                  <LogoMark className="size-6" />
                  <Wordmark className="text-base" />
                </Link>
                {pathname.startsWith('/dashboard/collection') ? (
                  <Link
                    href="/dashboard"
                    className="ml-auto inline-flex h-11 items-center px-1 font-medium text-sm text-brand"
                  >
                    Boards
                  </Link>
                ) : (
                  <Link
                    href="/dashboard/collections"
                    className="ml-auto inline-flex h-11 items-center px-1 font-medium text-sm text-brand"
                  >
                    Collections
                  </Link>
                )}
                <Button
                  variant="ghost"
                  size="icon-lg"
                  className="size-11"
                  aria-label="Search boards"
                  onClick={() => setSearching(true)}
                >
                  <Search className="size-5" />
                </Button>
              </header>
              <main className="min-h-0 flex-1 overflow-y-auto">{children}</main>
            </div>
          </div>
          <Sheet open={sheet} onOpenChange={setSheet}>
            <SheetContent side="left" className="p-0 data-[side=left]:w-72">
              <SheetTitle className="sr-only">Menu</SheetTitle>
              {sidebar}
            </SheetContent>
          </Sheet>
          <NewBoardDialog
            folder={folder}
            open={creating}
            onOpenChange={setCreating}
            signedIn={Boolean(me && !me.isGuest)}
          />
          <SearchDialog
            open={searching}
            onOpenChange={setSearching}
            signedIn={Boolean(me && !me.isGuest)}
          />
        </ShellActions.Provider>
      </Destination.Provider>
    </MeContext.Provider>
  );
}
