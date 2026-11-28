'use client';

import type { Board, Me } from '@mentroo/shared';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useCaptcha } from '@/components/captcha';
import { Logo } from '@/components/logo';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { ApiError, api } from '@/lib/api';
import { ensureGuestSession, supabase } from '@/lib/supabase';

// Excalidraw needs the browser.
const BoardRoom = dynamic(() => import('@/components/board/board-room').then((m) => m.BoardRoom), {
  ssr: false,
  loading: () => <Loading />,
});

type Phase =
  | { kind: 'loading' }
  | { kind: 'name'; inviteToken: string | null }
  | { kind: 'ready'; board: Board; me: Me }
  | { kind: 'error'; title: string; message: string };

const tokenFromHash = () => new URLSearchParams(location.hash.slice(1)).get('i');

export default function BoardPage() {
  const { id } = useParams<{ id: string }>();
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const { widget, getToken } = useCaptcha();

  const open = useCallback(
    async (inviteToken: string | null) => {
      try {
        const me = await api.me();
        const board = inviteToken ? await api.join(id, inviteToken) : await api.board(id);
        // Participants don't need the token in the address bar once they're on the board.
        if (inviteToken && board.role !== 'owner')
          history.replaceState(null, '', location.pathname);
        if (me.isGuest && me.displayName === 'Guest') setPhase({ kind: 'name', inviteToken: null });
        else setPhase({ kind: 'ready', board, me });
      } catch (err) {
        if (err instanceof ApiError && (err.status === 404 || err.code === 'invalid_invite'))
          setPhase({
            kind: 'error',
            title: 'This board isn’t available',
            message:
              err.code === 'invalid_invite'
                ? 'The link has expired or was reset. Ask the host for a new one.'
                : 'It may have been deleted, or you need an invite link to join it.',
          });
        else
          setPhase({
            kind: 'error',
            title: 'Something went wrong',
            message: (err as Error).message,
          });
      }
    },
    [id],
  );

  useEffect(() => {
    void (async () => {
      const inviteToken = tokenFromHash();
      const { data } = await supabase().auth.getSession();
      if (!data.session) {
        if (inviteToken) setPhase({ kind: 'name', inviteToken });
        else
          setPhase({
            kind: 'error',
            title: 'You need an invite link',
            message: 'Ask the host for the link to this board, or sign in if it’s yours.',
          });
        return;
      }
      await open(inviteToken);
    })();
  }, [open]);

  if (phase.kind === 'loading') return <Loading />;
  if (phase.kind === 'error')
    return (
      <Screen>
        <Card className="w-full max-w-sm">
          <CardHeader>
            <CardTitle className="text-xl">{phase.title}</CardTitle>
            <CardDescription>{phase.message}</CardDescription>
          </CardHeader>
          <CardFooter className="gap-2">
            <Button variant="outline" className="flex-1" asChild>
              <Link href="/">Home</Link>
            </Button>
            <Button className="flex-1" asChild>
              <Link href={`/login?next=${encodeURIComponent(`/b/${id}`)}`}>Sign in</Link>
            </Button>
          </CardFooter>
        </Card>
      </Screen>
    );
  if (phase.kind === 'name')
    return (
      <>
        <NamePrompt
          onSubmit={async (name) => {
            await ensureGuestSession(await getToken());
            await api.updateMe(name);
            await open(phase.inviteToken ?? tokenFromHash());
          }}
        />
        {widget}
      </>
    );
  return <BoardRoom initialBoard={phase.board} me={phase.me} />;
}

function Screen({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-full flex-col">
      <header className="px-6 py-5">
        <Logo />
      </header>
      <main className="flex flex-1 items-center justify-center p-6 pb-24">{children}</main>
    </div>
  );
}

function NamePrompt({ onSubmit }: { onSubmit: (name: string) => Promise<void> }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Screen>
      <Card className="w-full max-w-sm">
        <form
          className="contents"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            try {
              await onSubmit(name.trim());
            } catch (err) {
              toast.error(err instanceof Error ? err.message : 'Could not join.');
              setBusy(false);
            }
          }}
        >
          <CardHeader>
            <CardTitle className="text-xl">What’s your name?</CardTitle>
            <CardDescription>It’s shown next to your cursor and on the call.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2">
            <Label htmlFor="name">Your name</Label>
            <Input
              id="name"
              autoFocus
              required
              maxLength={40}
              placeholder="e.g. Priya"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="h-10"
            />
          </CardContent>
          <CardFooter className="flex-col gap-2">
            <Button type="submit" size="lg" className="h-10 w-full" disabled={busy || !name.trim()}>
              {busy && <Spinner />}
              Join the board
            </Button>
            <p className="text-center text-muted-foreground text-xs">No account needed.</p>
          </CardFooter>
        </form>
      </Card>
    </Screen>
  );
}

function Loading() {
  return (
    <div className="flex h-full items-center justify-center text-muted-foreground">
      <Spinner className="size-6" />
    </div>
  );
}
