'use client';

import { useEffect, useState } from 'react';
import { browserAccount } from '@/lib/browser-account';

/**
 * Whether this browser has a signed-in account (not a guest). First-time visitors have no
 * session to look up, so they never download the sign-in code until they need it.
 */
export function useSignedIn() {
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    void browserAccount()
      .then((id) => setSignedIn(Boolean(id)))
      .catch(() => setSignedIn(false));
  }, []);
  return signedIn;
}
