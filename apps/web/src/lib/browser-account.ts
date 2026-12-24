export const isSessionKey = (key: string) => /^sb-.*-auth-token$/.test(key);

/** Avoid loading the auth client on public pages for first-time visitors. */
export async function browserAccount() {
  if (!Object.keys(localStorage).some(isSessionKey)) return null;
  const { supabase } = await import('./supabase');
  const { data, error } = await supabase().auth.getSession();
  if (error) throw error;
  const user = data.session?.user;
  return user && !user.is_anonymous ? user.id : null;
}
