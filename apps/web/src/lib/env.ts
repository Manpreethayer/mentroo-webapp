/** Public settings, inlined at build time. Local defaults match `pnpm stack:up`. */
export const env = {
  appUrl: process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3100',
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'http://127.0.0.1:55321',
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '',
  apiUrl: process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4100',
  collabUrl: process.env.NEXT_PUBLIC_COLLAB_URL ?? 'ws://localhost:4101',
  turnstileSiteKey: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? '',
};
