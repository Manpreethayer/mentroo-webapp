'use client';

import { ArrowUpRight, Pencil } from 'lucide-react';
import { useEffect, useState } from 'react';
import { LogoMark } from '@/components/logo';
import { browserAccount, isSessionKey } from '@/lib/browser-account';
import styles from './portfolio.module.css';

export function ProfileFooter({ handle }: { handle: string }) {
  const [viewer, setViewer] = useState<'visitor' | 'owner' | 'unknown'>('unknown');
  useEffect(() => {
    let request: AbortController | undefined;
    async function check() {
      request?.abort();
      const controller = new AbortController();
      request = controller;
      setViewer('unknown');
      try {
        const id = await browserAccount();
        if (controller.signal.aborted) return;
        if (!id) return setViewer('visitor');
        const { api } = await import('@/lib/api');
        const page = await api.myPublication(
          id,
          AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
        );
        if (!controller.signal.aborted) setViewer(page.handle === handle ? 'owner' : 'visitor');
      } catch {
        // Keep the generic link if ownership cannot be verified.
      }
    }
    const storage = (event: StorageEvent) => {
      if (!event.key || isSessionKey(event.key)) void check();
    };
    void check();
    window.addEventListener('storage', storage);
    return () => {
      request?.abort();
      window.removeEventListener('storage', storage);
    };
  }, [handle]);

  return (
    <footer>
      <a className={styles.credit} href="/dashboard/page">
        <LogoMark className="size-5" />
        {viewer === 'owner' ? (
          <>
            Edit my page <Pencil size={14} />
          </>
        ) : (
          <>
            {viewer === 'visitor' ? 'Create your page on Mentroo' : 'My Page on Mentroo'}{' '}
            <ArrowUpRight size={14} />
          </>
        )}
      </a>
      <a className={styles.report} href={`/report-abuse?profile=${encodeURIComponent(handle)}`}>
        Report this page
      </a>
    </footer>
  );
}
