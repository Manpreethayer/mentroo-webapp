'use client';

import { FEATURES } from '@mentroo/shared/constants';
import { useEffect, useState } from 'react';
import { loadLocalBook } from './loaders';

interface InstallPrompt extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/**
 * Install Mentroo as an app (Chrome, Edge; Safari has Add to Dock / Home Screen in its share
 * menu). Returns what to call to install, or null when the browser doesn't offer it (or it's
 * already installed). Installed apps also keep their storage for good.
 */
export function useInstall() {
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  useEffect(() => {
    const on = (e: Event) => {
      e.preventDefault();
      setPrompt(e as InstallPrompt);
    };
    const installed = () => setPrompt(null);
    window.addEventListener('beforeinstallprompt', on);
    window.addEventListener('appinstalled', installed);
    return () => {
      window.removeEventListener('beforeinstallprompt', on);
      window.removeEventListener('appinstalled', installed);
    };
  }, []);
  if (!prompt) return null;
  return async () => {
    await prompt.prompt();
    await prompt.userChoice;
    setPrompt(null);
  };
}

const OFFLINE_PAGES = [
  '/dashboard',
  ...(FEATURES.books ? ['/dashboard/books'] : []),
  ...(FEATURES.recordings ? ['/dashboard/replays'] : []),
  '/dashboard/collections',
  '/dashboard/collections/shared',
  '/dashboard/collection',
  '/dashboard/shared',
  '/dashboard/deleted',
  '/local',
  '/local/board',
  ...(FEATURES.books ? ['/local/book'] : []),
];

/**
 * A page and the code it starts with (its scripts and styles), so it opens offline even if
 * it was never visited online. The service worker keeps each as it passes.
 */
async function warmPage(path: string, files: Set<string>) {
  const res = await fetch(path);
  if (!res.ok) return;
  const html = await res.text();
  for (const m of html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/g))
    if (m[1]) files.add(m[1]);
}

let warming = false;
/** Only prime device routes and their dependencies in V1. The first navigation may
 * have loaded scripts before the service worker took control, including the canvas. */
export function warmOfflineCache() {
  if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
  let cancelled = false;
  const warm = async () => {
    if (warming || !navigator.onLine) return;
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise((resolve) =>
        navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }),
      );
    await new Promise((resolve) => (window.requestIdleCallback ?? setTimeout)(resolve));
    if (cancelled || warming || !navigator.onLine) return;
    warming = true;
    try {
      const files = new Set<string>();
      // Reuse chunks already loaded on the first visit, even if originally fetched
      // before registration. Never prefetch private API data or signed image URLs.
      for (const resource of performance.getEntriesByType('resource')) {
        const url = new URL(resource.name, location.href);
        if (url.origin === location.origin && url.pathname.startsWith('/_next/static/'))
          files.add(url.pathname + url.search);
      }
      const connection = (
        navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }
      ).connection;
      const metered = connection?.saveData || connection?.effectiveType?.endsWith('2g');
      await Promise.allSettled([
        ...OFFLINE_PAGES.map((path) => warmPage(path, files)),
        ...(FEATURES.books && !metered
          ? [
              fetch('/pdfjs/pdf.worker.min.mjs'),
              loadLocalBook(),
              import('@/lib/pdf').then((m) => m.pdfjs()),
            ]
          : []),
      ]);
      // The V1 manifest contains the essential drawing runtime. The optional
      // reader build includes the entire app, so don't fetch that on metered links.
      if (!FEATURES.books || !metered) {
        const extras: string[] = await fetch('/offline-files.json')
          .then((r) => (r.ok ? r.json() : []))
          .catch(() => []);
        for (const file of extras) files.add(file);
      }
      const paths = [...files];
      for (let i = 0; i < paths.length && navigator.onLine; i += 6)
        await Promise.allSettled(paths.slice(i, i + 6).map((f) => fetch(f)));
    } finally {
      warming = false;
    }
  };
  const start = () => {
    void warm().catch(() => {});
  };
  window.addEventListener('online', start);
  start();
  return () => {
    cancelled = true;
    window.removeEventListener('online', start);
  };
}
