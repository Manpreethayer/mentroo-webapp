import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env } from './env';

let client: SupabaseClient | null = null;

/** The browser's Supabase client (session kept in localStorage; there is no server rendering of user data). */
export function supabase(): SupabaseClient {
  client ??= createClient(env.supabaseUrl, env.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });
  return client;
}

export async function accessToken(): Promise<string | null> {
  const { data } = await supabase().auth.getSession();
  return data.session?.access_token ?? null;
}

/**
 * A session for someone without an account (Supabase anonymous sign-in). Used by "Start a
 * session" on the landing page and by people opening an invite link. Needs a Turnstile token.
 */
export async function ensureGuestSession(captchaToken: string | null) {
  const { data } = await supabase().auth.getSession();
  if (data.session) return data.session;
  const { data: signed, error } = await supabase().auth.signInAnonymously({
    options: captchaToken ? { captchaToken } : {},
  });
  if (error || !signed.session) throw new Error(error?.message ?? 'Could not start a session.');
  return signed.session;
}
