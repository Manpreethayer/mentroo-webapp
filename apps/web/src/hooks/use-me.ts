'use client';

import type { Me } from '@mentroo/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { supabase } from '@/lib/supabase';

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
        if (!cancelled) setMe(m);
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
