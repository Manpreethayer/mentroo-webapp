'use client';

import type { BoardSummary, Me } from '@mentroo/shared';
import {
  Archive,
  Check,
  Copy,
  LogOut,
  MoreHorizontal,
  PenLine,
  Plus,
  UserRound,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Logo } from '@/components/logo';
import { ThemeToggle } from '@/components/theme-toggle';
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
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { useMe } from '@/hooks/use-me';
import { api } from '@/lib/api';
import { supabase } from '@/lib/supabase';

const ago = (iso: string | null) => {
  if (!iso) return 'No sessions yet';
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days <= 0) return 'Last session today';
  if (days === 1) return 'Last session yesterday';
  return `Last session ${days} days ago`;
};

export default function Dashboard() {
  const { me, loading } = useMe({ requireAccount: true });
  const [boards, setBoards] = useState<BoardSummary[] | null>(null);
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    try {
      setBoards(await api.boards());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not load your boards.');
    }
  }, []);

  useEffect(() => {
    if (me) void load();
  }, [me, load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setAdding(true);
    try {
      const s = await api.createBoard(name.trim());
      setName('');
      setBoards((list) => [s, ...(list ?? [])]);
      toast.success(`“${s.title}” is ready. Copy the invite link to send it.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not create the board.');
    } finally {
      setAdding(false);
    }
  }

  if (loading || !me) {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner className="size-6" />
      </div>
    );
  }

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-10 border-b bg-background/80 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-3">
          <Logo href="/dashboard" />
          <div className="flex items-center gap-1">
            <ThemeToggle />
            <AccountMenu me={me} />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-6 py-10">
        <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <h1 className="font-semibold text-3xl tracking-tight">Your boards</h1>
            <p className="mt-1 text-muted-foreground">
              One board for each person, group or project. Every session goes on it.
            </p>
          </div>
          <form onSubmit={add} className="flex w-full gap-2 sm:w-auto">
            <Input
              placeholder="Board name, e.g. Priya or Design team"
              aria-label="Board name"
              value={name}
              maxLength={60}
              onChange={(e) => setName(e.target.value)}
              className="h-9 sm:w-64"
            />
            <Button type="submit" size="lg" disabled={adding || !name.trim()}>
              {adding ? <Spinner /> : <Plus />} New board
            </Button>
          </form>
        </div>

        {boards === null ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-40 rounded-xl" />
            ))}
          </div>
        ) : boards.length === 0 ? (
          <Card className="items-center border-dashed py-14 text-center shadow-none">
            <div className="flex size-12 items-center justify-center rounded-full bg-secondary text-secondary-foreground">
              <UserRound className="size-6" />
            </div>
            <CardHeader className="w-full max-w-md">
              <CardTitle>Create your first board</CardTitle>
              <CardDescription>
                Name it after a person, group or project above. You’ll get a link to send. Invite
                one person or share it with a whole group. Nobody needs an account.
              </CardDescription>
            </CardHeader>
          </Card>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {boards.map((s) => (
              <li key={s.id}>
                <BoardCard
                  board={s}
                  onArchived={() => setBoards((list) => list?.filter((x) => x.id !== s.id) ?? null)}
                />
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}

function AccountMenu({ me }: { me: Me }) {
  const router = useRouter();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Account">
          <Avatar className="size-7">
            <AvatarFallback className="bg-secondary text-secondary-foreground text-xs">
              {me.displayName.slice(0, 1).toUpperCase()}
            </AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="font-normal">
          <div className="font-medium">{me.displayName}</div>
          <div className="truncate text-muted-foreground text-xs">{me.email}</div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={async () => {
            await supabase().auth.signOut();
            router.replace('/');
          }}
        >
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function BoardCard({ board, onArchived }: { board: BoardSummary; onArchived: () => void }) {
  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState(false);

  async function copyLink() {
    try {
      const full = await api.board(board.id);
      if (!full.inviteUrl) return;
      try {
        await navigator.clipboard.writeText(full.inviteUrl);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } catch {
        toast.message(`Share this link for “${board.title}”`, {
          description: full.inviteUrl,
          duration: 20_000,
        });
      }
    } catch {
      toast.error('Could not get the link.');
    }
  }

  async function archive() {
    try {
      await api.archiveBoard(board.id);
      onArchived();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not remove the board.');
    }
  }

  return (
    <Card className="h-full transition-shadow hover:shadow-md">
      <CardHeader>
        <div className="flex items-center gap-3">
          <Avatar className="size-10">
            <AvatarFallback className="bg-secondary font-semibold text-secondary-foreground">
              {board.title.slice(0, 1).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <CardTitle className="truncate">{board.title}</CardTitle>
            <CardDescription>
              {board.sessionCount} {board.sessionCount === 1 ? 'session' : 'sessions'} ·{' '}
              {ago(board.lastSessionAt)}
            </CardDescription>
          </div>
        </div>
        <CardAction>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={`More for ${board.title}`}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem variant="destructive" onSelect={() => setConfirming(true)}>
                <Archive /> Remove board
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </CardAction>
      </CardHeader>
      <CardFooter className="mt-auto gap-2">
        <Button asChild className="flex-1">
          <Link href={`/b/${board.id}`}>
            <PenLine /> Open board
          </Link>
        </Button>
        <Button variant="outline" onClick={copyLink}>
          {copied ? <Check className="text-success" /> : <Copy />}
          {copied ? 'Copied' : 'Invite link'}
        </Button>
      </CardFooter>

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove “{board.title}”?</AlertDialogTitle>
            <AlertDialogDescription>
              It disappears from your list. The board and its replays are kept.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={archive}>
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
