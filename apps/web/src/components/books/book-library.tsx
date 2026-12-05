'use client';

import { type Book, LIMITS, type SharedBook } from '@mentroo/shared';
import { BookOpen, FileUp, LogOut, MoreHorizontal, Pencil, Trash2, Users } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { api } from '@/lib/api';
import { forgetBook } from '@/lib/pdf';
import { cn } from '@/lib/utils';
import { useAccount } from '../app/app-shell';
import { BookCover, ProgressBar, progressText } from './book-cover';
import { useAddBook } from './use-add-book';
import { useReadTogether } from './use-read-together';

/**
 * Your books: textbooks, notes, papers. Read one on its own page, with your highlights, notes,
 * flashcards and progress; or bring it onto a board to read with others.
 */
export function BookLibrary() {
  const me = useAccount();
  const [books, setBooks] = useState<Book[] | null>(null);
  const [filter, setFilter] = useState('');
  const { add, progress } = useAddBook();
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const together = useReadTogether();
  const [renaming, setRenaming] = useState<Book | null>(null);
  const [deleting, setDeleting] = useState<Book | null>(null);

  const [shared, setShared] = useState<SharedBook[]>([]);
  useEffect(() => {
    api.books.shared().then(setShared, () => setShared([]));
    api.books.list().then(setBooks, (err) => {
      toast.error(err instanceof Error ? err.message : 'Could not load your books.');
      setBooks([]);
    });
  }, []);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    const book = await add(file);
    if (book) {
      setBooks((all) => [book, ...(all ?? [])]);
      toast.success(`“${book.name}” is in your library`, {
        action: { label: 'Read', onClick: () => window.location.assign(`/read/${book.id}`) },
      });
    }
  };

  const shown = (books ?? []).filter((b) =>
    b.name.toLowerCase().includes(filter.trim().toLowerCase()),
  );

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: dropping a file is a shortcut for the button
    <div
      className={cn(
        'mx-auto min-h-full w-full max-w-5xl px-4 py-8 sm:px-8 sm:py-10',
        dragging && 'bg-brand/5',
      )}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        void upload(e.dataTransfer.files[0]);
      }}
    >
      <div className="mb-6 flex flex-wrap items-end gap-3">
        <div className="mr-auto">
          <h1 className="font-heading font-medium text-3xl tracking-tight">Books</h1>
          <p className="mt-1 text-muted-foreground">
            Read alone with your notes and flashcards, or bring a book onto a board to read with
            others.
          </p>
        </div>
        {(books?.length ?? 0) > 6 && (
          <Input
            placeholder="Find a book"
            aria-label="Find a book"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="w-48"
          />
        )}
        <input
          ref={input}
          type="file"
          accept="application/pdf,.pdf"
          className="hidden"
          onChange={(e) => {
            void upload(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <Button onClick={() => input.current?.click()} disabled={progress !== null}>
          {progress === null ? <FileUp /> : <Spinner />}
          {progress === null ? 'Add a book' : `Uploading… ${Math.round(progress * 100)}%`}
        </Button>
      </div>

      {books === null ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-6">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="aspect-[3/4] rounded-md" />
          ))}
        </div>
      ) : books.length === 0 ? (
        <button
          type="button"
          onClick={() => input.current?.click()}
          className="flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed px-6 py-16 text-center transition-colors hover:border-brand hover:bg-brand/5"
        >
          <BookOpen className="size-8 text-muted-foreground" />
          <span className="font-medium">Add your first book</span>
          <span className="max-w-md text-muted-foreground text-sm">
            A textbook, your notes or a paper, as a PDF up to {LIMITS.documentBytes / 1024 / 1024}{' '}
            MB. Pick one or drop it here.
          </span>
        </button>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-6 gap-y-8">
          {shown.map((b) => (
            <li key={b.id} className="group relative">
              <Link href={`/read/${b.id}`} className="block outline-none">
                <BookCover
                  book={b}
                  className="transition-transform group-hover:-translate-y-0.5 group-focus-within:ring-2 group-focus-within:ring-ring"
                />
                <span className="mt-2 line-clamp-2 font-medium text-sm leading-snug">{b.name}</span>
              </Link>
              <span className="mt-0.5 block text-muted-foreground text-xs">
                {progressText(b) ?? `${b.pages} pages`}
              </span>
              <span className="mt-1 block">
                <ProgressBar book={b} />
              </span>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="secondary"
                    size="icon-sm"
                    aria-label={`More for ${b.name}`}
                    className="absolute top-1.5 right-1.5 opacity-0 shadow group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
                  >
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  <DropdownMenuItem asChild>
                    <Link href={`/read/${b.id}`}>
                      <BookOpen /> Read
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void together.open(b.id)}>
                    <Users /> Read together
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setRenaming(b)}>
                    <Pencil /> Rename
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(b)}>
                    <Trash2 /> Delete
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          ))}
        </ul>
      )}

      {shared.length > 0 && (
        <section className="mt-12">
          <h2 className="mb-1 font-heading font-medium text-xl tracking-tight">Shared with me</h2>
          <p className="mb-5 text-muted-foreground text-sm">
            Books people invited you to read with them. They open in their reading room.
          </p>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-6 gap-y-8">
            {shared.map(({ roomId, ownerName, book }) => (
              <li key={roomId} className="group relative">
                <Link href={`/b/${roomId}`} className="block outline-none">
                  <BookCover
                    book={book}
                    className="transition-transform group-hover:-translate-y-0.5 group-focus-within:ring-2 group-focus-within:ring-ring"
                  />
                  <span className="mt-2 line-clamp-2 font-medium text-sm leading-snug">
                    {book.name}
                  </span>
                </Link>
                <span className="mt-0.5 block text-muted-foreground text-xs">
                  {progressText(book) ?? `${ownerName}’s book`}
                </span>
                <span className="mt-1 block">
                  <ProgressBar book={book} />
                </span>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="secondary"
                      size="icon-sm"
                      aria-label={`More for ${book.name}`}
                      className="absolute top-1.5 right-1.5 opacity-0 shadow group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
                    >
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      variant="destructive"
                      onSelect={() =>
                        api.removeMember(roomId, me.id).then(
                          () => {
                            setShared((all) => all.filter((x) => x.roomId !== roomId));
                            toast.success(`You left “${book.name}”`);
                          },
                          () => toast.error('Could not leave. Try again.'),
                        )
                      }
                    >
                      <LogOut /> Leave
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </li>
            ))}
          </ul>
        </section>
      )}

      <RenameDialog
        book={renaming}
        onClose={() => setRenaming(null)}
        onRenamed={(id, name) =>
          setBooks((all) => all?.map((b) => (b.id === id ? { ...b, name } : b)) ?? null)
        }
      />
      <AlertDialog open={Boolean(deleting)} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{deleting?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              It’s removed from your library and from any board you brought it onto, with everyone’s
              highlights and notes on it. This can’t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={async () => {
                const b = deleting;
                if (!b) return;
                try {
                  await api.books.remove(b.id);
                  forgetBook(b.id);
                  setBooks((all) => all?.filter((x) => x.id !== b.id) ?? null);
                  toast.success(`Deleted “${b.name}”`);
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : 'Could not delete it.');
                }
              }}
            >
              Delete book
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function RenameDialog({
  book,
  onClose,
  onRenamed,
}: {
  book: Book | null;
  onClose: () => void;
  onRenamed: (id: string, name: string) => void;
}) {
  const [name, setName] = useState('');
  useEffect(() => setName(book?.name ?? ''), [book]);
  return (
    <AlertDialog open={Boolean(book)} onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent>
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const v = name.trim();
            if (!book || !v) return;
            try {
              await api.books.rename(book.id, v);
              onRenamed(book.id, v);
              onClose();
            } catch (err) {
              toast.error(err instanceof Error ? err.message : 'Could not rename it.');
            }
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Rename book</AlertDialogTitle>
          </AlertDialogHeader>
          <Input
            aria-label="Book name"
            value={name}
            maxLength={LIMITS.documentName}
            onChange={(e) => setName(e.target.value)}
            autoFocus
          />
          <AlertDialogFooter>
            <AlertDialogCancel type="button">Cancel</AlertDialogCancel>
            <Button type="submit" disabled={!name.trim()}>
              Save
            </Button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}
