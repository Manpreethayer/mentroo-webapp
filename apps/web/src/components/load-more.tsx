'use client';

import { useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';

/**
 * The end of a paged list: loads the next page when it scrolls into view, with a button for
 * keyboards, screen readers and anyone whose browser didn't fire the observer.
 */
export function LoadMore({
  hasMore,
  loading,
  onLoad,
  label = 'Show more',
}: {
  hasMore: boolean;
  loading: boolean;
  onLoad: () => void;
  label?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !hasMore) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) onLoad();
    });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, onLoad]);

  if (!hasMore) return null;
  return (
    <div ref={ref} className="flex justify-center py-4">
      <Button variant="outline" onClick={onLoad} disabled={loading}>
        {loading && <Spinner />}
        {label}
      </Button>
    </div>
  );
}
