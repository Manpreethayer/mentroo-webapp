'use client';

import { FEATURES } from '@mentroo/shared/constants';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';

/**
 * Registers the service worker (public/sw.js) so Mentroo works offline and can be installed.
 * Production only: in development it would serve stale code over hot reloads.
 */
export function ServiceWorker() {
  // Visitors following a profile link shouldn't download the offline dashboard.
  const publicProfile = /^\/(?:@|%40)/.test(usePathname());
  useEffect(() => {
    if (publicProfile) return;
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    const release = Object.entries(FEATURES)
      .filter(([, on]) => on)
      .map(([key]) => key)
      .join(',');
    void navigator.serviceWorker.register(`/sw.js?features=${release}`).catch(() => {});
  }, [publicProfile]);
  return null;
}
