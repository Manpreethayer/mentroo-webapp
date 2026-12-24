'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

// A dashboard or open canvas belongs to the account that loaded it. Stop
// rendering it (including dialogs and live connections) if that session ends.
// Token refreshes for the same user must leave the drawing intact.
export function useSessionChanged(userId: string | undefined) {
  const [changed, setChanged] = useState(false);
  useEffect(() => {
    if (!userId) return;
    let active = true;
    const auth = supabase().auth;
    const check = (id: string | undefined) => {
      if (active && id !== userId) setChanged(true);
    };
    const { data } = auth.onAuthStateChange((_event, session) => check(session?.user.id));
    // A page restored from the browser's back/forward cache may have missed sign-out.
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) void auth.getSession().then(({ data }) => check(data.session?.user.id));
    };
    window.addEventListener('pageshow', restored);
    return () => {
      active = false;
      data.subscription.unsubscribe();
      window.removeEventListener('pageshow', restored);
    };
  }, [userId]);
  return changed;
}
