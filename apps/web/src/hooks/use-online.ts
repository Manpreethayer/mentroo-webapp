'use client';

import { useSyncExternalStore } from 'react';

function subscribeNetwork(cb: () => void) {
  window.addEventListener('online', cb);
  window.addEventListener('offline', cb);
  return () => {
    window.removeEventListener('online', cb);
    window.removeEventListener('offline', cb);
  };
}

/** A browser hint only. Requests still handle server or connection failures. */
export function useOnline() {
  return useSyncExternalStore(
    subscribeNetwork,
    () => navigator.onLine,
    () => true,
  );
}
