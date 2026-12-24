'use client';

import type { Me } from '@mentroo/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { supabase } from '@/lib/supabase';

const KEPT = 'mentroo:me';
const rememberMe = (me: Me) => {
  try {
    localStorage.setItem(KEPT, JSON.stringify(me));
  } catch {}
};
const keptMe = (id: string): Me | null => {
  try {
    const me = JSON.parse(localStorage.getItem(KEPT) ?? 'null') as Me | null;
    return me?.id === id ? me : null;
  } catch {
    return null;
  }
};
/** Forget who was signed in here (signing out). */
export const forgetMe = () => {
  try {
    localStorage.removeItem(KEPT);
  } catch {}
};

/** The signed-in user. With `requireAccount`, guests and signed-out visitors go to /login. */
export function useMe({ requireAccount = false } = {}) {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { data } = await supabase().auth.getSession();
      if (!data.session || (requireAccount && data.session.user.is_anonymous)) {
        if (requireAccount) router.replace(`/login?next=${encodeURIComponent(location.pathname)}`);
        setLoading(false);
        return;
      }
      try {
        const m = await api.me();
        if (!cancelled) {
          rememberMe(m);
          setMe(m);
        }
      } catch (error) {
        if (
          error instanceof ApiError &&
          (error.status === 401 || error.code === 'agreement_required')
        ) {
          // A deleted account or declined review must not restore the cached
          // profile or redirect /login back here. Preserve newer sessions and device work.
          if (cancelled) return;
          setMe(null);
          const auth = supabase().auth;
          const current = await auth.getSession();
          if (!cancelled && current.data.session?.access_token === data.session.access_token) {
            forgetMe();
            await auth.signOut({ scope: 'local' });
          }
          return;
        }
        // Offline: who you were last time, if it's the same session.
        const kept = keptMe(data.session.user.id);
        if (!cancelled && kept) setMe(kept);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [requireAccount, router]);

  return { me, setMe, loading };
}
