'use client';

import { useEffect, useRef } from 'react';
import { env } from '@/lib/env';

// Mounted only on the public route. The server-rendered profile stays interactive
// even before hydration, and links never wait for the counter request.
export function PublicActivity({ handle, version }: { handle: string; version: number }) {
  const seen = useRef('');
  useEffect(() => {
    const url = `${env.apiUrl}/v1/pages/${handle}/events`;
    const send = (target: string) => {
      void fetch(url, {
        method: 'POST',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        keepalive: true,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ version, target }),
      }).catch(() => {});
    };
    const view = () => {
      const key = `${handle}:${version}`;
      if (document.visibilityState !== 'visible' || seen.current === key) return;
      seen.current = key;
      send('view');
    };
    const click = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button > 1 || !(event.target instanceof Element)) return;
      const target =
        event.target.closest<HTMLAnchorElement>('a[data-page-target]')?.dataset.pageTarget;
      if (target) send(target);
    };
    view();
    document.addEventListener('visibilitychange', view);
    document.addEventListener('click', click);
    document.addEventListener('auxclick', click);
    return () => {
      document.removeEventListener('visibilitychange', view);
      document.removeEventListener('click', click);
      document.removeEventListener('auxclick', click);
    };
  }, [handle, version]);
  return null;
}
