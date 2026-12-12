'use client';

import { useEffect } from 'react';
import { Spinner } from '@/components/ui/spinner';

/**
 * The old home for boards and PDFs on this device (and installed apps' first page): they're in
 * the app's Boards and Library now, with the account's.
 */
export default function LocalPage() {
  useEffect(() => location.replace('/dashboard'), []);
  return (
    <div className="flex h-full items-center justify-center">
      <Spinner className="size-6" />
    </div>
  );
}
