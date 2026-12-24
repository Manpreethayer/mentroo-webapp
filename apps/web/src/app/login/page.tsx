'use client';

import { FEATURES, LIMITS } from '@mentroo/shared/constants';
import { ArrowLeft } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Agreement } from '@/components/agreement';
import { useCaptcha } from '@/components/captcha';
import { Logo } from '@/components/logo';
import { ThemeToggle } from '@/components/theme-toggle';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/components/ui/input-otp';
import { Label } from '@/components/ui/label';
import { LimitedInput } from '@/components/ui/limited-input';
import { Spinner } from '@/components/ui/spinner';
import { api } from '@/lib/api';
import { supabase } from '@/lib/supabase';

/** Only same-site paths, so a crafted link can't send people elsewhere after signing in. */
const safeNext = (next: string | null) =>
  next?.startsWith('/') && !next.startsWith('//') && !/[\\\r\n\t]/.test(next) ? next : '/dashboard';

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get('next'));
  const { widget, getToken } = useCaptcha();
  const [agreed, setAgreed] = useState(false);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  /** A guest adding their email keeps their id (and boards); otherwise a normal sign-in. */
  const [mode, setMode] = useState<'upgrade' | 'login' | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void supabase()
      .auth.getSession()
      .then(({ data }) => {
        if (data.session?.user.is_anonymous) setMode('upgrade');
        else if (data.session) router.replace(next);
        else setMode('login');
      });
  }, [next, router]);

  async function login(address: string) {
    const { error } = await supabase().auth.signInWithOtp({
      email: address,
      options: { shouldCreateUser: true, captchaToken: (await getToken()) ?? undefined },
    });
    if (error) throw error;
  }

  async function sendCode(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || !mode || !agreed) return;
    // Autofill can populate the visible field before React receives a change event.
    const address = String(new FormData(e.currentTarget).get('email') ?? '')
      .trim()
      .toLowerCase();
    if (!address) return;
    if (address.length > LIMITS.email) {
      toast.error(`Use an email address of up to ${LIMITS.email} characters.`);
      return;
    }
    setEmail(address);
    setBusy(true);
    try {
      if (mode === 'upgrade') {
        const { error } = await supabase().auth.updateUser({ email: address });
        if (error?.code === 'email_exists') {
          toast.message('You already have an account. Sign in to it instead.', {
            description: 'Your guest membership stays separate from your existing account.',
          });
          await supabase().auth.signOut({ scope: 'local' });
          setMode('login');
          await login(address);
        } else if (error) throw error;
      } else {
        await login(address);
      }
      setStep('code');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not send the code.');
    } finally {
      setBusy(false);
    }
  }

  async function verify(token: string) {
    if (busy || !agreed) return;
    setBusy(true);
    let id: string;
    try {
      const { data, error } = await supabase().auth.verifyOtp({
        email: email.trim().toLowerCase(),
        token,
        type: mode === 'upgrade' ? 'email_change' : 'email',
      });
      if (error) throw error;
      if (!data.session) throw new Error('Could not start a session.');
      id = data.session.user.id;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'That code did not work.');
      setCode('');
      setBusy(false);
      return;
    }
    // The code has been consumed. A slow profile service mustn't ask for it again.
    try {
      if (mode === 'upgrade') await supabase().auth.refreshSession();
      await api.acceptAgreement(id);
      await api.me();
    } catch {
      toast.message('Signed in. Reconnect to load your account boards.');
    }
    router.replace(next);
  }

  return (
    <Card className="w-full max-w-sm">
      {step === 'email' ? (
        <form onSubmit={sendCode} className="contents">
          <CardHeader>
            <CardTitle className="text-xl">
              {mode === 'upgrade'
                ? FEATURES.recordings
                  ? 'Keep your boards and recordings'
                  : 'Keep your boards'
                : 'Sign in or create an account'}
            </CardTitle>
            <CardDescription>We’ll email you a 6-digit code. No password needed.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2">
            <Label htmlFor="email">Email</Label>
            <LimitedInput
              limit={LIMITS.email}
              id="email"
              name="email"
              type="email"
              required
              autoFocus
              autoComplete="email"
              placeholder="you@example.com"
              defaultValue={email}
              readOnly={busy}
              className="h-11 text-base"
            />
            <Agreement checked={agreed} onChange={setAgreed} disabled={busy} />
          </CardContent>
          <CardFooter>
            <Button
              type="submit"
              size="lg"
              className="h-11 w-full"
              disabled={busy || !mode || !agreed}
            >
              {busy && <Spinner />}
              Email me a code
            </Button>
          </CardFooter>
        </form>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (code.length === 6) void verify(code);
          }}
          className="contents"
        >
          <CardHeader>
            <CardTitle className="text-xl">Check your email</CardTitle>
            <CardDescription>
              Enter the code we sent to <span className="font-medium text-foreground">{email}</span>
              .
            </CardDescription>
          </CardHeader>
          <CardContent className="flex justify-center">
            <InputOTP
              maxLength={6}
              autoFocus
              value={code}
              onChange={setCode}
              onComplete={(v: string) => void verify(v)}
              disabled={busy}
              aria-label="6-digit code"
            >
              <InputOTPGroup>
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <InputOTPSlot key={i} index={i} className="size-9 text-lg min-[375px]:size-11" />
                ))}
              </InputOTPGroup>
            </InputOTP>
          </CardContent>
          <CardFooter className="flex-col gap-2">
            <Button
              type="submit"
              size="lg"
              className="h-10 w-full"
              disabled={busy || code.length !== 6}
            >
              {busy && <Spinner />}
              Continue
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="w-full text-muted-foreground"
              disabled={busy}
              onClick={() => {
                setCode('');
                setStep('email');
              }}
            >
              <ArrowLeft /> Use a different email
            </Button>
          </CardFooter>
        </form>
      )}
      {widget}
    </Card>
  );
}

export default function LoginPage() {
  return (
    <div className="flex min-h-full flex-col">
      <header className="flex items-center justify-between px-6 py-5">
        <Logo />
        <ThemeToggle />
      </header>
      <main className="flex flex-1 items-center justify-center p-6 pb-24">
        <Suspense fallback={<Spinner className="size-6" />}>
          <LoginForm />
        </Suspense>
      </main>
    </div>
  );
}
