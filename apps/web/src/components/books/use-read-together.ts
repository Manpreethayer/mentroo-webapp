'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { api } from '@/lib/api';

/**
 * Read a book with others: open its reading room (made the first time). The room has the call,
 * people and an invite link, Follow, the laser, shared highlights and recording. No drawing
 * board is involved.
 */
export function useReadTogether() {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const open = async (bookId: string) => {
    setBusy(bookId);
    try {
      const { roomId } = await api.books.room(bookId);
      router.push(`/b/${roomId}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not open the reading room.');
      setBusy(null);
    }
  };
  return { open, busy };
}
