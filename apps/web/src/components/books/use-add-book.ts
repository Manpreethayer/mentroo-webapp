'use client';

import type { Book } from '@mentroo/shared';
import { useState } from 'react';
import { toast } from 'sonner';
import { uploadBook } from '@/lib/pdf';

/** Upload a book into your library, with progress; one at a time. */
export function useAddBook() {
  const [progress, setProgress] = useState<number | null>(null);
  const add = async (file: File): Promise<Book | null> => {
    if (progress !== null) return null;
    if (file.type && file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) {
      toast.error('Only PDFs can go in your library.');
      return null;
    }
    setProgress(0);
    try {
      return await uploadBook(file, setProgress);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'The book could not be added.');
      return null;
    } finally {
      setProgress(null);
    }
  };
  return { add, progress };
}
