'use client';

import type { Me } from '@mentroo/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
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
        rememberMe(m);
        if (!cancelled) setMe(m);
      } catch {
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
