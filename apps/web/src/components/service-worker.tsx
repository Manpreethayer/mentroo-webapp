'use client';

import { useEffect } from 'react';

/**
 * Registers the service worker (public/sw.js) so Mentroo works offline and can be installed.
 * Production only: in development it would serve stale code over hot reloads.
 */
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    void navigator.serviceWorker.register('/sw.js').catch(() => {});
  }, []);
  return null;
}
