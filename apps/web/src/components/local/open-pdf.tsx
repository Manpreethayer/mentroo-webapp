'use client';

import { type ChangeEvent, useRef, useState } from 'react';
import { toast } from 'sonner';
import { addBook, type LocalBook } from '@/lib/local/store';
import { readPdfFile } from '@/lib/pdf';

/** Why a PDF couldn't be kept here, in words for the person. */
function reason(err: unknown) {
  if ((err as Error).name === 'QuotaExceededError')
    return 'This browser is out of space. Delete a PDF, or sign in to keep PDFs in your account.';
  return err instanceof Error ? err.message : 'The PDF could not be added.';
}

/**
 * Keep a PDF on this device (no account): check it opens, draw its cover, store the file.
 * Throws an Error whose message can be shown as it is.
 */
export async function addPdfHere(file: File): Promise<LocalBook> {
  if (file.type && file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name))
    throw new Error('Only PDFs can be opened in the reader.');
  try {
    return await addBook(file, await readPdfFile(file));
  } catch (err) {
    throw new Error(reason(err));
  }
}

/** The reader for a PDF kept on this device. */
export const devicePdfUrl = (id: string) => `/local/book?id=${id}`;

/**
 * "Open a PDF" with no account: pick a file, keep it on this device and open it in the reader.
 * Render `input` somewhere on the page; call `pick` from a button.
 */
export function useOpenPdf() {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const onChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      const book = await addPdfHere(file);
      window.location.assign(devicePdfUrl(book.id));
    } catch (err) {
      toast.error((err as Error).message);
      setBusy(false);
    }
  };
  return {
    busy,
    pick: () => ref.current?.click(),
    input: (
      <input
        ref={ref}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={onChange}
        aria-hidden
        tabIndex={-1}
      />
    ),
  };
}
