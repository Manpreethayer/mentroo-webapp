'use client';

import { Turnstile, type TurnstileInstance } from '@marsidev/react-turnstile';
import { useCallback, useEffect, useRef } from 'react';
import { env } from '@/lib/env';

/**
 * Cloudflare Turnstile, invisible unless it needs the person. Supabase checks the token on
 * every sign-in (guest and email), which keeps bots from creating free boards and calls.
 */
export function useCaptcha() {
  const ref = useRef<TurnstileInstance | null>(null);
  const token = useRef<string | null>(null);
  const pending = useRef<((value: string | null) => void) | null>(null);

  useEffect(() => () => pending.current?.(null), []);

  // Never submit an empty token when verification is enabled. A token arriving
  // during a request belongs to that request only, including on retries.
  const getToken = useCallback(async (): Promise<string | null> => {
    if (!env.turnstileSiteKey) return null;
    if (pending.current) throw new Error('Verification is already in progress.');
    const value =
      token.current ??
      (await new Promise<string | null>((resolve) => {
        const timer = setTimeout(() => pending.current?.(null), 30_000);
        pending.current = (result) => {
          clearTimeout(timer);
          pending.current = null;
          resolve(result);
        };
      }));
    token.current = null;
    ref.current?.reset();
    if (!value) throw new Error('Verification timed out. Check your connection and try again.');
    return value;
  }, []);

  const widget = env.turnstileSiteKey ? (
    <Turnstile
      ref={ref}
      siteKey={env.turnstileSiteKey}
      options={{ size: 'invisible', appearance: 'interaction-only' }}
      onSuccess={(value) => {
        if (pending.current) pending.current(value);
        else token.current = value;
      }}
      onExpire={() => {
        token.current = null;
        ref.current?.reset();
      }}
    />
  ) : null;

  return { widget, getToken };
}
