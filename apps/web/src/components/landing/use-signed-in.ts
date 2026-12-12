'use client';

import { useEffect, useState } from 'react';

/**
 * Whether this browser has a signed-in account (not a guest). First-time visitors have no
 * session to look up, so they never download the sign-in code until they need it.
 */
export function useSignedIn() {
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    if (!Object.keys(localStorage).some((k) => /^sb-.*-auth-token$/.test(k))) return;
    void import('@/lib/supabase')
      .then(({ supabase }) => supabase().auth.getSession())
      .then(({ data }) => setSignedIn(Boolean(data.session && !data.session.user.is_anonymous)));
  }, []);
  return signedIn;
}
