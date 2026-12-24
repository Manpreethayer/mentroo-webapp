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

export async function accessToken(expectedUserId?: string): Promise<string | null> {
  const { data } = await supabase().auth.getSession();
  // A delayed autosave or reconnect must never borrow another account's token.
  if (expectedUserId && data.session?.user.id !== expectedUserId) return null;
  return data.session?.access_token ?? null;
}

// A guest opening a board from a collection is already signed in. Only
// request verification when we actually need to create a guest session.
export async function ensureGuestSession(getToken: () => Promise<string | null>) {
  const { data } = await supabase().auth.getSession();
  if (data.session) return data.session;
  const captchaToken = await getToken();
  const { data: signed, error } = await supabase().auth.signInAnonymously({
    options: captchaToken ? { captchaToken } : {},
  });
  if (error || !signed.session) throw new Error(error?.message ?? 'Could not open the board.');
  return signed.session;
}
