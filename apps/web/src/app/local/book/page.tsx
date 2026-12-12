'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import { loadLocalBook } from '@/components/local/loaders';
import { Spinner } from '@/components/ui/spinner';

function Loading() {
  return (
    <div className="flex h-full items-center justify-center">
      <Spinner className="size-6" />
    </div>
  );
}

// PDF.js and the reader need the browser.
const LocalBook = dynamic(() => loadLocalBook().then((m) => m.LocalBook), {
  ssr: false,
  loading: () => <Loading />,
});

/** A book on this device (`?id=`): one page for all, so it opens offline. */
export default function LocalBookPage() {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    const found = new URLSearchParams(location.search).get('id');
    if (found) setId(found);
    else location.replace('/dashboard/books');
  }, []);
  return id ? <LocalBook id={id} /> : <Loading />;
}
