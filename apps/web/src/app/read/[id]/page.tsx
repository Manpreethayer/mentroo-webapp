'use client';

import type { Book } from '@mentroo/shared';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useReadTogether } from '@/components/books/use-read-together';
import { MessagePage } from '@/components/message-page';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useMe } from '@/hooks/use-me';
import { api } from '@/lib/api';

// PDF.js and the reader need the browser.
const SoloReader = dynamic(() => import('@/components/reader/reader').then((m) => m.SoloReader), {
  ssr: false,
  loading: () => <Loading />,
});

function Loading() {
  return (
    <div className="flex h-full items-center justify-center">
      <Spinner className="size-6" />
    </div>
  );
}

const NARROW = '(max-width: 799px)';
const subscribe = (cb: () => void) => {
  const mq = window.matchMedia(NARROW);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
};

/** A book from your library, read on its own page. */
export default function ReadPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { me } = useMe({ requireAccount: true });
  const [book, setBook] = useState<Book | null>(null);
  const [missing, setMissing] = useState(false);
  const together = useReadTogether();
  const mobile = useSyncExternalStore(
    subscribe,
    () => window.matchMedia(NARROW).matches,
    () => false,
  );

  useEffect(() => {
    if (!me) return;
    api.books.get(id).then(
      (r) => setBook(r.book),
      () => setMissing(true),
    );
  }, [id, me]);

  useEffect(() => {
    if (book) document.title = `${book.name} · Mentroo`;
  }, [book]);

  if (missing)
    return (
      <MessagePage
        title="This PDF isn’t here"
        message="It was deleted, or it isn’t in your library."
      >
        <Button asChild>
          <Link href="/dashboard/books">Your library</Link>
        </Button>
      </MessagePage>
    );
  if (!me || !book) return <Loading />;
  return (
    <div className="fixed inset-0">
      <SoloReader
        book={book}
        meId={me.id}
        meName={me.displayName}
        mobile={mobile}
        onBack={() => router.push('/dashboard/books')}
        onReadTogether={() => void together.open(book.id)}
      />
    </div>
  );
}
