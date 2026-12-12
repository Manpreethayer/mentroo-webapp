'use client';

import { useEffect, useState } from 'react';
import { movedTo } from '@/lib/local/store';
import { supabase } from '@/lib/supabase';

/**
 * The account signed in in this browser, if any (not a guest): `undefined` while checking,
 * `null` when there's none. Read from the saved session, so it works offline too.
 */
export function useAccount() {
  const [account, setAccount] = useState<{ id: string } | null | undefined>(undefined);
  useEffect(() => {
    const auth = supabase().auth;
    const read = (user: { id: string; is_anonymous?: boolean } | undefined | null) =>
      setAccount(user && !user.is_anonymous ? { id: user.id } : null);
    void auth.getSession().then(({ data }) => read(data.session?.user));
    const { data } = auth.onAuthStateChange((_event, session) => read(session?.user));
    return () => data.subscription.unsubscribe();
  }, []);
  return account;
}

/** Where a board or book that moved into the account lives now. */
export const accountUrl = (kind: 'board' | 'book', id: string) =>
  kind === 'board' ? `/b/${id}` : `/read/${id}`;

/**
 * If a board or book that's no longer here moved into the account, go to it there. True when
 * leaving (so the page shows nothing meanwhile).
 */
export function leaveIfMoved(kind: 'board' | 'book', localId: string) {
  const to = movedTo(kind, localId);
  if (!to) return false;
  window.location.replace(accountUrl(kind, to));
  return true;
}
