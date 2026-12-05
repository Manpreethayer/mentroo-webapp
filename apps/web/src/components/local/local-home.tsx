'use client';

import { LIMITS } from '@mentroo/shared/constants';
import {
  BookOpen,
  Download,
  FileUp,
  HardDrive,
  LogIn,
  MoreHorizontal,
  Pencil,
  PenLine,
  Plus,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { when } from '@/components/app/board-list';
import { BookCover } from '@/components/books/book-cover';
import { Logo } from '@/components/logo';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import {
  addBook,
  createBoard,
  deleteBoard,
  deleteBook,
  type LocalBoard,
  type LocalBook,
  listBoards,
  listBooks,
  onLocalChange,
  storageUse,
  updateBoard,
  updateBook,
} from '@/lib/local/store';
import { forgetBook, readPdfFile } from '@/lib/pdf';
import { cn } from '@/lib/utils';
import { BackupButtons } from './backup-buttons';
import { ConfirmDialog, NameDialog } from './dialogs';
import { useInstall, warmOfflineCache } from './offline';

/** Object URLs for stored pictures (previews, covers), freed when they change. */
function useBlobUrls<T extends { id: string }>(items: T[] | null, field: keyof T) {
  const urls = useMemo(() => {
    const m = new Map<string, string>();
    for (const it of items ?? []) {
      const b = it[field];
      if (b instanceof Blob) m.set(it.id, URL.createObjectURL(b));
    }
    return m;
  }, [items, field]);
  useEffect(
    () => () => {
      for (const u of urls.values()) URL.revokeObjectURL(u);
    },
    [urls],
  );
  return urls;
}

const sizeText = (bytes: number) =>
  bytes > 1024 ** 3
    ? `${(bytes / 1024 ** 3).toFixed(1)} GB`
    : `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;

/**
 * Mentroo on this device: your boards and books, private and offline, no account. Sign in when
 * you want to share, work with others or use them on another device.
 */
export function LocalHome() {
  const [boards, setBoards] = useState<LocalBoard[] | null>(null);
  const [books, setBooks] = useState<LocalBook[] | null>(null);
  const [use, setUse] = useState<{ used: number; quota: number } | null>(null);
  const install = useInstall();

  const load = useCallback(() => {
    void listBoards().then(setBoards, () => setBoards([]));
    void listBooks().then(setBooks, () => setBooks([]));
    void storageUse().then(setUse);
  }, []);
  useEffect(() => {
    load();
    return onLocalChange(load);
  }, [load]);
  // Fetch what the board and reader need, so they open offline from now on.
  useEffect(() => warmOfflineCache(), []);

  const previews = useBlobUrls(boards, 'preview');
  const covers = useBlobUrls(books, 'cover');

  const newBoard = async () => {
    const b = await createBoard();
    window.location.assign(`/local/board?id=${b.id}`);
  };

  // Adding a book: read it here (pages, cover) and keep the file on this device.
  const input = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState(false);
  const add = async (file: File | undefined) => {
    if (!file || adding) return;
    if (file.type && file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) {
      toast.error('Only PDFs can be opened in the reader.');
      return;
    }
    setAdding(true);
    try {
      const info = await readPdfFile(file);
      const book = await addBook(file, info);
      toast.success(`“${book.name}” is on this device`, {
        action: {
          label: 'Read',
          onClick: () => window.location.assign(`/local/book?id=${book.id}`),
        },
      });
    } catch (err) {
      const quota = (err as Error).name === 'QuotaExceededError';
      toast.error(
        quota
          ? 'This browser is out of space for books. Delete one, or sign in to keep books in your account.'
          : err instanceof Error
            ? err.message
            : 'The book could not be added.',
      );
    } finally {
      setAdding(false);
    }
  };

  const [renaming, setRenaming] = useState<{
    kind: 'board' | 'book';
    id: string;
    name: string;
  } | null>(null);
  const [deleting, setDeleting] = useState<{
    kind: 'board' | 'book';
    id: string;
    name: string;
  } | null>(null);

  return (
    <div className="min-h-full">
      <header className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-4 sm:px-8">
        <Logo href="/" />
        <div className="flex items-center gap-2">
          <BackupButtons empty={!boards?.length && !books?.length} />
          {install && (
            <Button variant="outline" onClick={install}>
              <Download /> Install app
            </Button>
          )}
          <Button variant="outline" asChild>
            <a href="/login?next=%2Fdashboard">
              <LogIn /> Sign in
            </a>
          </Button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl px-4 pb-16 sm:px-8">
        <div className="mt-4 mb-10">
          <h1 className="flex items-center gap-2.5 font-heading font-medium text-3xl tracking-tight">
            <HardDrive className="size-7 text-brand" /> On this device
          </h1>
          <p className="mt-1 max-w-2xl text-muted-foreground">
            Private, and works offline. Nothing leaves this browser. Sign in when you want to share,
            work with others or use them on another device.
          </p>
        </div>

        <section>
          <div className="mb-4 flex items-end justify-between gap-3">
            <h2 className="font-heading font-medium text-xl tracking-tight">Boards</h2>
            <Button onClick={newBoard}>
              <Plus /> New board
            </Button>
          </div>
          {boards === null ? (
            <Skeleton className="aspect-[16/10] w-60 rounded-xl" />
          ) : boards.length === 0 ? (
            <button
              type="button"
              onClick={newBoard}
              className="flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors hover:border-brand hover:bg-brand/5"
            >
              <PenLine className="size-7 text-muted-foreground" />
              <span className="font-medium">Start a board</span>
              <span className="text-muted-foreground text-sm">
                Draw, plan or teach. Saved as you go.
              </span>
            </button>
          ) : (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(14.5rem,1fr))] gap-x-5 gap-y-7">
              {boards.map((b) => (
                <li key={b.id} className="group relative">
                  <a
                    href={`/local/board?id=${b.id}`}
                    className="block rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span
                      className={cn(
                        'relative block aspect-[16/10] overflow-hidden rounded-xl border shadow-xs transition-[box-shadow,transform] group-hover:-translate-y-0.5 group-hover:shadow-md',
                        previews.get(b.id) ? 'bg-[#fcfbf8]' : 'canvas-dots bg-muted/50',
                      )}
                    >
                      {previews.get(b.id) ? (
                        // biome-ignore lint/performance/noImgElement: a picture stored on this device
                        <img
                          src={previews.get(b.id)}
                          alt=""
                          className="size-full object-contain p-2"
                        />
                      ) : (
                        <span className="absolute inset-0 flex items-center justify-center text-muted-foreground text-xs">
                          Nothing drawn yet
                        </span>
                      )}
                    </span>
                  </a>
                  <div className="mt-2.5 flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <a
                        href={`/local/board?id=${b.id}`}
                        className="block truncate font-medium text-sm"
                      >
                        {b.title}
                      </a>
                      <span className="block text-muted-foreground text-xs">
                        Edited {when(new Date(b.updatedAt).toISOString())}
                      </span>
                    </div>
                    <ItemMenu
                      name={b.title}
                      onRename={() => setRenaming({ kind: 'board', id: b.id, name: b.title })}
                      onDelete={() => setDeleting({ kind: 'board', id: b.id, name: b.title })}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="mt-14">
          <div className="mb-4 flex items-end justify-between gap-3">
            <h2 className="font-heading font-medium text-xl tracking-tight">Books</h2>
            <input
              ref={input}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={(e) => {
                void add(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <Button variant="outline" onClick={() => input.current?.click()} disabled={adding}>
              {adding ? <Spinner /> : <FileUp />} Add a book
            </Button>
          </div>
          {books === null ? (
            <Skeleton className="aspect-[3/4] w-36 rounded-md" />
          ) : books.length === 0 ? (
            <button
              type="button"
              onClick={() => input.current?.click()}
              className="flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors hover:border-brand hover:bg-brand/5"
            >
              <BookOpen className="size-7 text-muted-foreground" />
              <span className="font-medium">Add a book</span>
              <span className="text-muted-foreground text-sm">
                A PDF up to {LIMITS.documentBytes / 1024 / 1024} MB. Highlight, take notes and make
                flashcards.
              </span>
            </button>
          ) : (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-6 gap-y-8">
              {books.map((b) => (
                <li key={b.id} className="group relative">
                  <a href={`/local/book?id=${b.id}`} className="block outline-none">
                    <BookCover
                      book={{ name: b.name, coverUrl: covers.get(b.id) ?? null }}
                      className="transition-transform group-hover:-translate-y-0.5 group-focus-within:ring-2 group-focus-within:ring-ring"
                    />
                  </a>
                  <div className="mt-2 flex items-start gap-1">
                    <div className="min-w-0 flex-1">
                      <a
                        href={`/local/book?id=${b.id}`}
                        className="line-clamp-2 font-medium text-sm leading-snug"
                      >
                        {b.name}
                      </a>
                      <span className="block text-muted-foreground text-xs">
                        {b.pages} pages · {sizeText(b.bytes)}
                      </span>
                    </div>
                    <ItemMenu
                      name={b.name}
                      onRename={() => setRenaming({ kind: 'book', id: b.id, name: b.name })}
                      onDelete={() => setDeleting({ kind: 'book', id: b.id, name: b.name })}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {use && use.used > 0 && (
          <p className="mt-14 text-muted-foreground text-xs">
            Using {sizeText(use.used)} of this browser’s space
            {use.quota ? ` (it allows about ${sizeText(use.quota)})` : ''}. Clearing this site’s
            data in the browser erases these boards and books.
          </p>
        )}
      </main>

      <NameDialog
        open={Boolean(renaming)}
        onOpenChange={(o) => !o && setRenaming(null)}
        title={renaming?.kind === 'book' ? 'Rename book' : 'Rename board'}
        value={renaming?.name ?? ''}
        onSave={async (name) => {
          if (!renaming) return;
          if (renaming.kind === 'board') await updateBoard(renaming.id, { title: name });
          else await updateBook(renaming.id, { name });
        }}
      />
      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Delete “${deleting?.name}”?`}
        message={
          deleting?.kind === 'book'
            ? 'The book and your notes, highlights and flashcards on it are erased from this device. This can’t be undone.'
            : 'It’s erased from this device. This can’t be undone.'
        }
        action="Delete"
        onConfirm={async () => {
          if (!deleting) return;
          if (deleting.kind === 'board') await deleteBoard(deleting.id);
          else {
            forgetBook(`local:${deleting.id}`);
            await deleteBook(deleting.id);
          }
          toast.success(`Deleted “${deleting.name}”`);
        }}
      />
    </div>
  );
}

function ItemMenu({
  name,
  onRename,
  onDelete,
}: {
  name: string;
  onRename: () => void;
  onDelete: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`More for ${name}`}
          className="-mt-0.5 shrink-0"
        >
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={onRename}>
          <Pencil /> Rename
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={onDelete}>
          <Trash2 /> Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
