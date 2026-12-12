'use client';

import type { Me } from '@mentroo/shared';
import { PanelLeft } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { createContext, useContext, useEffect, useState } from 'react';
import { warmOfflineCache } from '@/components/local/offline';
import { LogoMark, Wordmark } from '@/components/logo';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { Spinner } from '@/components/ui/spinner';
import { useMe } from '@/hooks/use-me';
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

const ShellActions = createContext<{ newBoard: () => void }>({ newBoard: () => {} });
/** Open the New board dialog (empty states use it). */
export const useNewBoard = () => useContext(ShellActions).newBoard;

/** Cmd/Ctrl+K opens search, wherever focus is. */
export function useSearchShortcut(open: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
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
  const pathname = usePathname();
  const [sheet, setSheet] = useState(false);
  const [creating, setCreating] = useState(false);
  const [searching, setSearching] = useState(false);
  useSearchShortcut(() => setSearching(true));

  // A page change closes the phone sheet.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on navigation
  useEffect(() => setSheet(false), [pathname]);

  // Fetch what the device's boards and PDFs need, so they open offline from now on.
  useEffect(() => warmOfflineCache(), []);

  if (loading)
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner className="size-6" />
      </div>
    );

  const sidebar = (
    <SidebarContent
      me={me}
      onNewBoard={() => setCreating(true)}
      onSearch={() => setSearching(true)}
      onNavigate={() => setSheet(false)}
    />
  );

  return (
    <MeContext.Provider value={me}>
      <ShellActions.Provider value={{ newBoard: () => setCreating(true) }}>
        <div className="flex h-full">
          <aside className="hidden w-64 shrink-0 border-r bg-card/40 md:block">{sidebar}</aside>
          <div className="flex min-w-0 flex-1 flex-col">
            <header className="flex h-14 shrink-0 items-center gap-2 border-b px-3 md:hidden">
              <Button
                variant="ghost"
                size="icon"
                aria-label="Open sidebar"
                onClick={() => setSheet(true)}
              >
                <PanelLeft />
              </Button>
              <Link href="/dashboard" className="flex items-center gap-2">
                <LogoMark className="size-6" />
                <Wordmark className="text-base" />
              </Link>
            </header>
            <main className="min-h-0 flex-1 overflow-y-auto">{children}</main>
          </div>
        </div>
        <Sheet open={sheet} onOpenChange={setSheet}>
          <SheetContent side="left" className="p-0 data-[side=left]:w-72" showCloseButton={false}>
            <SheetTitle className="sr-only">Menu</SheetTitle>
            {sidebar}
          </SheetContent>
        </Sheet>
        <NewBoardDialog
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
    </MeContext.Provider>
  );
}
