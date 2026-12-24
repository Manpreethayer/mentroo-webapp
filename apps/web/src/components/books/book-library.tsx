'use client';

import { type Book, LIMITS, type SharedBook } from '@mentroo/shared';
import { FEATURES } from '@mentroo/shared/constants';
import {
  BookOpen,
  CloudUpload,
  FileUp,
  LogOut,
  MoreHorizontal,
  Pencil,
  Trash2,
  Users,
  WifiOff,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useBlobUrls } from '@/components/local/blob-urls';
import { addPdfHere, devicePdfUrl } from '@/components/local/open-pdf';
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
import { LimitedInput } from '@/components/ui/limited-input';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { api } from '@/lib/api';
import { moveBook } from '@/lib/local/move';
import {
  deleteBook as deleteDeviceBook,
  type LocalBook,
  listBooks,
  onLocalChange,
  updateBook,
} from '@/lib/local/store';
import { forgetBook } from '@/lib/pdf';
import { cn } from '@/lib/utils';
import { useAccount } from '../app/app-shell';
import { BookCard } from './book-cover';
import { useAddBook } from './use-add-book';
import { useReadTogether } from './use-read-together';

type Entry =
  | { place: 'cloud'; id: string; name: string; at: number; book: Book }
  | { place: 'device'; id: string; name: string; at: number; book: LocalBook };

/**
 * Your library: textbooks, notes, papers. Books in your account and books kept only on this
 * device, side by side (each card says which). Read one with your highlights, notes, flashcards
 * and progress, or read it together with others.
 */
export function BookLibrary() {
  const me = useAccount();
  const [books, setBooks] = useState<Book[] | null>(null);
  const [deviceBooks, setDeviceBooks] = useState<LocalBook[]>([]);
  const [filter, setFilter] = useState('');
  const { add, progress } = useAddBook();
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const together = useReadTogether();
  const [renaming, setRenaming] = useState<Entry | null>(null);
  const [deleting, setDeleting] = useState<Entry | null>(null);
  const [moving, setMoving] = useState<string | null>(null);

  const [shared, setShared] = useState<SharedBook[]>([]);
  const [offline, setOffline] = useState(false);
  const signedIn = Boolean(me);
  const loadAccount = useCallback(async () => {
    // Signed out: just this device's.
    if (!signedIn) return setBooks([]);
    await api.books.list().then(setBooks, (err) => {
      // Offline: this device's, and say so.
      if (!navigator.onLine) setOffline(true);
      else toast.error(err instanceof Error ? err.message : 'Could not load your library.');
      setBooks((b) => b ?? []);
    });
  }, [signedIn]);
  useEffect(() => {
    if (FEATURES.readingRooms && signedIn) api.books.shared().then(setShared, () => setShared([]));
    void loadAccount();
    const loadDevice = () => void listBooks().then(setDeviceBooks, () => setDeviceBooks([]));
    loadDevice();
    return onLocalChange(loadDevice);
  }, [loadAccount, signedIn]);
  const covers = useBlobUrls(deviceBooks, 'cover');

  const [addingHere, setAddingHere] = useState(false);
  const upload = async (file: File | undefined) => {
    if (!file) return;
    // Signed out: kept on this device.
    if (!me) {
      setAddingHere(true);
      try {
        const local = await addPdfHere(file);
        toast.success(`“${local.name}” is on this device`, {
          action: { label: 'Read', onClick: () => window.location.assign(devicePdfUrl(local.id)) },
        });
      } catch (err) {
        toast.error((err as Error).message);
      } finally {
        setAddingHere(false);
      }
      return;
    }
    const book = await add(file);
    if (book) {
      setBooks((all) => [book, ...(all ?? [])]);
      toast.success(`“${book.name}” is in your library`, {
        action: { label: 'Read', onClick: () => window.location.assign(`/read/${book.id}`) },
      });
    }
  };

  const moveToAccount = async (book: LocalBook) => {
    if (moving || !me) return;
    setMoving(book.id);
    const id = toast.loading(`Moving “${book.name}”…`);
    try {
      const to = await moveBook(book, me.id, (f) =>
        toast.loading(`Moving “${book.name}”… ${Math.round(f * 100)}%`, { id }),
      );
      await loadAccount();
      toast.success(`“${book.name}” is in your account`, {
        id,
        action: { label: 'Read', onClick: () => window.location.assign(`/read/${to}`) },
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `“${book.name}” couldn’t move.`, {
        id,
        description: 'It’s still here, on this device.',
      });
    } finally {
      setMoving(null);
    }
  };

  const entries: Entry[] = [
    ...(books ?? []).map(
      (b): Entry => ({
        place: 'cloud',
        id: b.id,
        name: b.name,
        at: Date.parse(b.createdAt),
        book: b,
      }),
    ),
    ...deviceBooks.map(
      (b): Entry => ({ place: 'device', id: b.id, name: b.name, at: b.createdAt, book: b }),
    ),
  ].sort((a, b) => b.at - a.at);
  const q = filter.trim().toLowerCase();
  const shown = entries.filter((e) => e.name.toLowerCase().includes(q));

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
          <h1 className="font-heading font-medium text-3xl tracking-tight">Library</h1>
          <p className="mt-1 text-muted-foreground">
            Read PDFs{FEATURES.privateNotes && ' with your own highlights and notes'}
            {FEATURES.flashcards && ', and review flashcards'}.
            {FEATURES.readingRooms && ' Invite others to read together.'}
          </p>
        </div>
        {entries.length > 6 && (
          <LimitedInput
            limit={LIMITS.search}
            placeholder="Find a PDF"
            aria-label="Find a PDF"
            value={filter}
            onValueChange={setFilter}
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
        <Button onClick={() => input.current?.click()} disabled={progress !== null || addingHere}>
          {progress === null && !addingHere ? <FileUp /> : <Spinner />}
          {progress === null ? 'Add a PDF' : `Uploading… ${Math.round(progress * 100)}%`}
        </Button>
      </div>

      {offline && (
        <p className="mb-6 flex items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-muted-foreground text-sm">
          <WifiOff className="size-4 shrink-0" aria-hidden /> You’re offline. Showing the PDFs on
          this device.
        </p>
      )}
      {books === null ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-6">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="aspect-[3/4] rounded-md" />
          ))}
        </div>
      ) : entries.length === 0 ? (
        <button
          type="button"
          onClick={() => input.current?.click()}
          className="flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed px-6 py-16 text-center transition-colors hover:border-brand hover:bg-brand/5"
        >
          <BookOpen className="size-8 text-muted-foreground" />
          <span className="font-medium">Add your first PDF</span>
          <span className="max-w-md text-muted-foreground text-sm">
            A textbook, your notes or a paper, as a PDF up to {LIMITS.documentBytes / 1024 / 1024}{' '}
            MB. Pick one or drop it here.
          </span>
        </button>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-6 gap-y-8">
          {shown.map((e) =>
            e.place === 'cloud' ? (
              <li key={e.id}>
                <BookCard
                  href={`/read/${e.id}`}
                  book={e.book}
                  place="cloud"
                  menu={
                    <CardMenu name={e.name}>
                      <DropdownMenuItem asChild>
                        <Link href={`/read/${e.id}`}>
                          <BookOpen /> Read
                        </Link>
                      </DropdownMenuItem>
                      {FEATURES.readingRooms && (
                        <DropdownMenuItem onSelect={() => void together.open(e.id)}>
                          <Users /> Read together
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem onSelect={() => setRenaming(e)}>
                        <Pencil /> Rename
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(e)}>
                        <Trash2 /> Delete
                      </DropdownMenuItem>
                    </CardMenu>
                  }
                />
              </li>
            ) : (
              <li key={e.id}>
                <BookCard
                  href={`/local/book?id=${e.id}`}
                  book={{ name: e.name, pages: e.book.pages, coverUrl: covers.get(e.id) ?? null }}
                  place="device"
                  caption={moving === e.id ? 'Moving to your account…' : undefined}
                  menu={
                    <CardMenu name={e.name}>
                      <DropdownMenuItem asChild>
                        <Link href={`/local/book?id=${e.id}`}>
                          <BookOpen /> Read
                        </Link>
                      </DropdownMenuItem>
                      {me && (
                        <DropdownMenuItem
                          disabled={Boolean(moving)}
                          onSelect={() => void moveToAccount(e.book)}
                        >
                          <CloudUpload /> Move to account
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem onSelect={() => setRenaming(e)}>
                        <Pencil /> Rename
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(e)}>
                        <Trash2 /> Delete
                      </DropdownMenuItem>
                    </CardMenu>
                  }
                />
              </li>
            ),
          )}
        </ul>
      )}

      {FEATURES.readingRooms && shared.length > 0 && (
        <section className="mt-12">
          <h2 className="mb-1 font-heading font-medium text-xl tracking-tight">Shared with me</h2>
          <p className="mb-5 text-muted-foreground text-sm">
            PDFs people invited you to read with them. They open in their reading room.
          </p>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-6 gap-y-8">
            {shared.map(({ roomId, ownerName, book }) => (
              <li key={roomId}>
                <BookCard
                  href={`/b/${roomId}`}
                  book={book}
                  place="cloud"
                  caption={`${ownerName}’s PDF`}
                  menu={
                    <CardMenu name={book.name}>
                      <DropdownMenuItem
                        variant="destructive"
                        onSelect={() =>
                          me &&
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
                    </CardMenu>
                  }
                />
              </li>
            ))}
          </ul>
        </section>
      )}

      <RenameDialog
        entry={renaming}
        onClose={() => setRenaming(null)}
        onRenamed={(e, name) => {
          if (e.place === 'cloud')
            setBooks((all) => all?.map((b) => (b.id === e.id ? { ...b, name } : b)) ?? null);
        }}
      />
      <AlertDialog open={Boolean(deleting)} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{deleting?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleting?.place === 'device'
                ? 'The PDF and all your work on it are erased from this device. This can’t be undone.'
                : 'The PDF and all associated notes and highlights will be erased for everyone. This can’t be undone.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={async () => {
                const e = deleting;
                if (!e) return;
                try {
                  if (e.place === 'cloud') {
                    await api.books.remove(e.id);
                    forgetBook(e.id);
                    setBooks((all) => all?.filter((x) => x.id !== e.id) ?? null);
                  } else {
                    forgetBook(`local:${e.id}`);
                    await deleteDeviceBook(e.id);
                  }
                  toast.success(`Deleted “${e.name}”`);
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : 'Could not delete it.');
                }
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** The "…" menu over a book's cover. */
function CardMenu({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="secondary"
          size="icon-sm"
          aria-label={`More for ${name}`}
          className="absolute top-1.5 right-1.5 opacity-0 shadow group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
        >
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function RenameDialog({
  entry,
  onClose,
  onRenamed,
}: {
  entry: Entry | null;
  onClose: () => void;
  onRenamed: (entry: Entry, name: string) => void;
}) {
  const [name, setName] = useState('');
  useEffect(() => setName(entry?.name ?? ''), [entry]);
  return (
    <AlertDialog open={Boolean(entry)} onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent>
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const v = name.trim();
            if (!entry || !v) return;
            try {
              if (entry.place === 'cloud') await api.books.rename(entry.id, v);
              else await updateBook(entry.id, { name: v });
              onRenamed(entry, v);
              onClose();
            } catch (err) {
              toast.error(err instanceof Error ? err.message : 'Could not rename it.');
            }
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Rename PDF</AlertDialogTitle>
          </AlertDialogHeader>
          <LimitedInput
            limit={LIMITS.documentName}
            aria-label="PDF name"
            value={name}
            onValueChange={setName}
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
