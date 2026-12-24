'use client';

import type { Board, Me } from '@mentroo/shared';
import { FEATURES, LIMITS } from '@mentroo/shared/constants';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Agreement } from '@/components/agreement';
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
import { Label } from '@/components/ui/label';
import { LimitedInput } from '@/components/ui/limited-input';
import { Spinner } from '@/components/ui/spinner';
import { useSessionChanged } from '@/hooks/use-session-changed';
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
  | { kind: 'error'; title: string; message: string; retry?: boolean };

const tokenFromHash = () => new URLSearchParams(location.hash.slice(1)).get('i');

export default function BoardPage() {
  const { id } = useParams<{ id: string }>();
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const { widget, getToken } = useCaptcha();
  const changed = useSessionChanged(phase.kind === 'ready' ? phase.me.id : undefined);

  const open = useCallback(
    async (inviteToken: string | null) => {
      try {
        const me = await api.me();
        const board = inviteToken ? await api.join(id, inviteToken) : await api.board(id);
        if (board.kind === 'reading' && !FEATURES.readingRooms)
          throw new ApiError(404, 'not_found', 'Room unavailable.');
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
                : 'Check that you’re signed in with the invited email address, or ask the owner for a new link.',
          });
        else
          setPhase({
            kind: 'error',
            title: navigator.onLine ? 'Couldn’t open the board' : 'You’re offline',
            message:
              err instanceof ApiError
                ? err.message
                : 'Reconnect to open this shared board. You can still use boards saved on this device.',
            retry: true,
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
            message: 'Sign in with the invited email address or ask the owner for a link.',
          });
        return;
      }
      await open(inviteToken);
    })();
  }, [open]);

  if (changed)
    return (
      <Screen>
        <p>Your session has changed.</p>
        <Button asChild className="mt-4 h-11">
          <a href="/dashboard">Open dashboard</a>
        </Button>
      </Screen>
    );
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
            {phase.retry ? (
              <Button className="flex-1" onClick={() => location.reload()}>
                Try again
              </Button>
            ) : (
              <Button className="flex-1" asChild>
                <Link href={`/login?next=${encodeURIComponent(`/b/${id}`)}`}>Sign in</Link>
              </Button>
            )}
          </CardFooter>
        </Card>
      </Screen>
    );
  if (phase.kind === 'name')
    return (
      <>
        <NamePrompt
          needsAgreement={!!phase.inviteToken}
          onSubmit={async (name) => {
            const session = await ensureGuestSession(getToken);
            if (phase.inviteToken) await api.acceptAgreement(session.user.id);
            await api.updateMe(name);
            await open(phase.inviteToken ?? tokenFromHash());
          }}
        />
        {widget}
      </>
    );
  return <BoardRoom key={phase.board.id} initialBoard={phase.board} me={phase.me} />;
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

function NamePrompt({
  onSubmit,
  needsAgreement,
}: {
  needsAgreement: boolean;
  onSubmit: (name: string) => Promise<void>;
}) {
  const [agreed, setAgreed] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Screen>
      <Card className="w-full max-w-sm">
        <form
          className="contents"
          onSubmit={async (e) => {
            e.preventDefault();
            if (needsAgreement && !agreed) return;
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
            <CardDescription>
              It’s shown next to your cursor{FEATURES.audioCalls && ' and on the call'}.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2">
            <Label htmlFor="name">Your name</Label>
            <LimitedInput
              limit={LIMITS.displayName}
              id="name"
              autoFocus
              required
              placeholder="e.g. Priya"
              value={name}
              onValueChange={setName}
              className="h-10"
            />
            {needsAgreement && <Agreement checked={agreed} onChange={setAgreed} disabled={busy} />}
          </CardContent>
          <CardFooter className="flex-col gap-2">
            <Button
              type="submit"
              size="lg"
              className="h-10 w-full"
              disabled={busy || !name.trim() || (needsAgreement && !agreed)}
            >
              {busy && <Spinner />}
              Join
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
