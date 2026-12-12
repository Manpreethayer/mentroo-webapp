'use client';

import { useEffect, useState } from 'react';
import { loadLocalBoard, loadLocalBook } from './loaders';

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
  '/dashboard/books',
  '/dashboard/replays',
  '/dashboard/shared',
  '/dashboard/deleted',
  '/local',
  '/local/board',
  '/local/book',
];

/**
 * A page and the code it starts with (its scripts and styles), so it opens offline even if
 * it was never visited online. The service worker keeps each as it passes.
 */
async function warmPage(path: string) {
  const html = await (await fetch(path)).text();
  const files = new Set<string>();
  for (const m of html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/g))
    if (m[1]) files.add(m[1]);
  await Promise.allSettled([...files].map((f) => fetch(f)));
}

/**
 * While online, fetch what the local board and reader need (their code, PDF.js's worker), so
 * the service worker has it and they open offline next time. Quietly, when the page is idle.
 */
export function warmOfflineCache() {
  if (!('serviceWorker' in navigator)) return;
  let cancelled = false;
  void (async () => {
    // Only once the service worker handles this page: otherwise nothing would be kept.
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise((resolve) =>
        navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }),
      );
    await new Promise((resolve) => (window.requestIdleCallback ?? setTimeout)(resolve));
    if (cancelled) return;
    await Promise.allSettled([
      ...OFFLINE_PAGES.map(warmPage),
      fetch('/pdfjs/pdf.worker.min.mjs'),
      loadLocalBoard(),
      loadLocalBook(),
      import('@/lib/pdf').then((m) => m.pdfjs()),
    ]);
    // Then all the app's code, a few files at a time (kept ones come straight from the cache).
    const files: string[] = await fetch('/offline-files.json')
      .then((r) => (r.ok ? r.json() : []))
      .catch(() => []);
    for (let i = 0; i < files.length && !cancelled; i += 6)
      await Promise.allSettled(files.slice(i, i + 6).map((f) => fetch(f)));
  })();
  return () => {
    cancelled = true;
  };
}
