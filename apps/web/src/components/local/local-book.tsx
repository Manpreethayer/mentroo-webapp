'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { SoloReader } from '@/components/reader/reader';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { DEVICE_USER } from '@/lib/local/retag';
import { type LocalBook as Book, getBook, onLocalChange, updateBook } from '@/lib/local/store';
import { leaveIfMoved } from './account';
import { SignInToShare } from './dialogs';

const NARROW = '(max-width: 799px)';
const subscribe = (cb: () => void) => {
  const mq = window.matchMedia(NARROW);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
};

/**
 * A book kept on this device, read full screen with your highlights, notes, flashcards and
 * progress, all kept here too. Works offline.
 */
export function LocalBook({ id }: { id: string }) {
  const [book, setBook] = useState<Book | null | 'missing'>(null);
  const [sharing, setSharing] = useState(false);
  const mobile = useSyncExternalStore(
    subscribe,
    () => window.matchMedia(NARROW).matches,
    () => false,
  );

  useEffect(() => {
    getBook(id).then(
      (b) => {
        if (!b && leaveIfMoved('book', id)) return;
        setBook(b ?? 'missing');
        if (b) void updateBook(id, { openedAt: Date.now() });
      },
      () => setBook('missing'),
    );
    // Moved into the account from another tab: follow it there.
    return onLocalChange(() => {
      void getBook(id).then((b) => !b && leaveIfMoved('book', id));
    });
  }, [id]);
  useEffect(() => {
    if (book && book !== 'missing') document.title = `${book.name} · Mentroo`;
  }, [book]);

  if (book === 'missing')
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <h1 className="font-semibold text-xl">This PDF isn’t on this device</h1>
        <p className="max-w-sm text-muted-foreground">
          PDFs added without an account are kept in the browser they were added in.
        </p>
        <Button asChild>
          <a href="/dashboard/books">Your library</a>
        </Button>
      </div>
    );
  if (!book)
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner className="size-6" />
      </div>
    );
  return (
    <div className="fixed inset-0">
      <SoloReader
        book={{ id: book.id, name: book.name, pages: book.pages, mine: true, coverUrl: null }}
        meId={DEVICE_USER}
        meName="You"
        mobile={mobile}
        onDevice
        onBack={() => window.location.assign('/dashboard/books')}
        onReadTogether={() => setSharing(true)}
      />
      <SignInToShare open={sharing} onOpenChange={setSharing} what="book" id={book.id} />
    </div>
  );
}
