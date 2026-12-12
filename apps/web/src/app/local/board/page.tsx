'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import { loadLocalBoard } from '@/components/local/loaders';
import { Spinner } from '@/components/ui/spinner';

function Loading() {
  return (
    <div className="flex h-full items-center justify-center">
      <Spinner className="size-6" />
    </div>
  );
}

// Excalidraw needs the browser.
const LocalBoard = dynamic(() => loadLocalBoard().then((m) => m.LocalBoard), {
  ssr: false,
  loading: () => <Loading />,
});

/**
 * A board on this device. One page for every board (`?id=`), so the service worker keeps a
 * single copy and any board opens offline.
 */
export default function LocalBoardPage() {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    const found = new URLSearchParams(location.search).get('id');
    if (found) setId(found);
    else location.replace('/dashboard');
  }, []);
  return id ? <LocalBoard id={id} /> : <Loading />;
}
