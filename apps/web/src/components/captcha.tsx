'use client';

import { Turnstile, type TurnstileInstance } from '@marsidev/react-turnstile';
import { useCallback, useRef, useState } from 'react';
import { env } from '@/lib/env';

/**
 * Cloudflare Turnstile, invisible unless it needs the person. Supabase checks the token on
 * every sign-in (guest and email), which keeps bots from creating free boards and calls.
 */
export function useCaptcha() {
  const ref = useRef<TurnstileInstance | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const waiters = useRef<((t: string | null) => void)[]>([]);

  const resolve = (t: string | null) => {
    setToken(t);
    if (t) for (const w of waiters.current.splice(0)) w(t);
  };

  /** A fresh token (each one works once). Resolves immediately when Turnstile is off. */
  const getToken = useCallback(async (): Promise<string | null> => {
    if (!env.turnstileSiteKey) return null;
    const current = token;
    if (current) {
      setToken(null);
      ref.current?.reset();
      return current;
    }
    return new Promise((r) => {
      waiters.current.push(r);
      setTimeout(() => r(null), 15_000);
    });
  }, [token]);

  const widget = env.turnstileSiteKey ? (
    <Turnstile
      ref={ref}
      siteKey={env.turnstileSiteKey}
      options={{ size: 'invisible', appearance: 'interaction-only' }}
      onSuccess={resolve}
      onExpire={() => {
        setToken(null);
        ref.current?.reset();
      }}
    />
  ) : null;

  return { widget, getToken };
}
