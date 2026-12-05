'use client';

import { ArrowLeft } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { toast } from 'sonner';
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
import { Input } from '@/components/ui/input';
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/components/ui/input-otp';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { api } from '@/lib/api';
import { supabase } from '@/lib/supabase';

/** Only same-site paths, so a crafted link can't send people elsewhere after signing in. */
const safeNext = (next: string | null) =>
  next?.startsWith('/') && !next.startsWith('//') ? next : '/dashboard';

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get('next'));
  const { widget, getToken } = useCaptcha();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  /** A guest adding their email keeps their id (and boards); otherwise a normal sign-in. */
  const [mode, setMode] = useState<'upgrade' | 'login'>('login');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void supabase()
      .auth.getSession()
      .then(({ data }) => {
        if (data.session?.user.is_anonymous) setMode('upgrade');
        else if (data.session) router.replace(next);
      });
  }, [next, router]);

  async function login(address: string) {
    const { error } = await supabase().auth.signInWithOtp({
      email: address,
      options: { shouldCreateUser: true, captchaToken: (await getToken()) ?? undefined },
    });
    if (error) throw error;
  }

  async function sendCode(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const address = email.trim().toLowerCase();
      if (mode === 'upgrade') {
        const { error } = await supabase().auth.updateUser({ email: address });
        if (error?.code === 'email_exists') {
          toast.message('You already have an account. Sign in to it instead.', {
            description: 'This quick board stays on this device until it expires.',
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
    setBusy(true);
    try {
      const { error } = await supabase().auth.verifyOtp({
        email: email.trim().toLowerCase(),
        token,
        type: mode === 'upgrade' ? 'email_change' : 'email',
      });
      if (error) throw error;
      await supabase().auth.refreshSession();
      // Creates the profile, and stops a former guest's boards from expiring.
      await api.me();
      router.replace(next);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'That code did not work.');
      setCode('');
      setBusy(false);
    }
  }

  return (
    <Card className="w-full max-w-sm">
      {step === 'email' ? (
        <form onSubmit={sendCode} className="contents">
          <CardHeader>
            <CardTitle className="text-xl">
              {mode === 'upgrade'
                ? 'Keep your boards and recordings'
                : 'Sign in or create an account'}
            </CardTitle>
            <CardDescription>We’ll email you a 6-digit code. No password needed.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              type="email"
              required
              autoFocus
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="h-10"
            />
          </CardContent>
          <CardFooter>
            <Button type="submit" size="lg" className="h-10 w-full" disabled={busy || !email}>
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
                  <InputOTPSlot key={i} index={i} className="size-11 text-lg" />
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
              onClick={() => setStep('email')}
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
