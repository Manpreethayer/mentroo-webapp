'use client';

import {
  DOC,
  type DocumentMeta,
  type Flashcard,
  LIMITS,
  NOTEBOOK,
  type ReadingProgress,
} from '@mentroo/shared';
import { FileText, FileUp, MoreHorizontal, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import type * as Y from 'yjs';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Spinner } from '@/components/ui/spinner';
import { api } from '@/lib/api';
import { countPages } from '@/lib/page-ranges';
import { forgetPdf, PdfUploadError, uploadPdf } from '@/lib/pdf';
import { cn } from '@/lib/utils';
import { useYMap } from './use-ymap';

const sizeOf = (bytes: number) =>
  bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`;

/** Add a PDF: upload it, then list it on the board for everyone. */
export function useAddPdf(boardId: string, doc: Y.Doc | null, meId: string) {
  const [progress, setProgress] = useState<number | null>(null);
  const add = async (file: File) => {
    if (!doc || progress !== null) return null;
    if (file.type && file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) {
      toast.error('Only PDFs can be opened in the reader.');
      return null;
    }
    setProgress(0);
    try {
      const d = await uploadPdf(boardId, file, setProgress);
      doc.getMap<DocumentMeta>(DOC.documents).set(d.id, {
        name: d.name,
        pages: d.pages,
        bytes: d.bytes,
        addedBy: meId,
        created: Date.now(),
      });
      return d.id;
    } catch (err) {
      toast.error(
        err instanceof PdfUploadError || err instanceof Error
          ? err.message
          : 'The PDF could not be added.',
      );
      return null;
    } finally {
      setProgress(null);
    }
  };
  return { add, progress };
}

/** Take a PDF off the board: the file, and everyone's marks and bookmarks on it. */
export async function removePdf(boardId: string, doc: Y.Doc, id: string, notebook: Y.Doc | null) {
  await api.documents.remove(boardId, id);
  forgetPdf(boardId, id);
  // Your own marks, progress and cards on it (other people's go unseen: the PDF is gone).
  notebook?.transact(() => {
    notebook.getMap(NOTEBOOK.progress).delete(id);
    for (const name of [NOTEBOOK.marks, NOTEBOOK.cards]) {
      const map = notebook.getMap<{ doc: string }>(name);
      for (const [k, v] of map.entries()) if (v.doc === id) map.delete(k);
    }
  });
  doc.transact(() => {
    doc.getMap(DOC.documents).delete(id);
    for (const name of [DOC.marks, DOC.bookmarks]) {
      const map = doc.getMap<{ doc: string }>(name);
      for (const [k, v] of map.entries()) if (v.doc === id) map.delete(k);
    }
  });
}

/**
 * The board's PDFs: what's there to read, and a way to add one. Anyone who can draw can add a
 * PDF; the host, or whoever added it, can remove it.
 */
export function Library({
  boardId,
  doc,
  meId,
  isOwner,
  canDraw,
  notebook,
  onOpen,
}: {
  boardId: string;
  doc: Y.Doc;
  meId: string;
  isOwner: boolean;
  canDraw: boolean;
  notebook: Y.Doc | null;
  onOpen: (id: string) => void;
}) {
  const reading = new Map(useYMap<ReadingProgress>(notebook, NOTEBOOK.progress));
  const allCards = useYMap<Flashcard>(notebook, NOTEBOOK.cards);
  const now = Date.now();
  const due = new Map<string, number>();
  for (const [, c] of allCards) if (c.due <= now) due.set(c.doc, (due.get(c.doc) ?? 0) + 1);
  const documents = useYMap<DocumentMeta>(doc, DOC.documents).sort(
    (a, b) => b[1].created - a[1].created,
  );
  const { add, progress } = useAddPdf(boardId, doc, meId);
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    const id = await add(file);
    if (id) onOpen(id);
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: dropping a file is a shortcut for the button
    <div
      className={cn(
        'flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-5',
        dragging && 'bg-brand/10',
      )}
      onDragOver={(e) => {
        if (!canDraw) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        if (canDraw) void pick(e.dataTransfer.files[0]);
      }}
    >
      <div>
        <h2 className="font-heading font-semibold text-lg">Read together</h2>
        <p className="text-muted-foreground text-sm">
          Open a book, notes or a paper on this board. Everyone here can read along, highlight and
          bookmark pages.
        </p>
      </div>

      {canDraw && (
        <>
          <input
            ref={input}
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            onChange={(e) => {
              void pick(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            disabled={progress !== null}
            onClick={() => input.current?.click()}
            className="flex flex-col items-center gap-2 rounded-xl border-2 border-dashed px-4 py-6 text-center text-sm transition-colors hover:border-brand hover:bg-brand/5 disabled:opacity-80"
          >
            {progress === null ? (
              <>
                <FileUp className="size-6 text-muted-foreground" />
                <span className="font-medium">Add a PDF</span>
                <span className="text-muted-foreground text-xs">
                  Or drop one here. Up to {LIMITS.documentBytes / 1024 / 1024} MB.
                </span>
              </>
            ) : (
              <>
                <Spinner className="size-5" />
                <span className="font-medium">Uploading… {Math.round(progress * 100)}%</span>
                <span className="h-1.5 w-40 overflow-hidden rounded-full bg-muted">
                  <span
                    className="block h-full bg-brand transition-[width]"
                    style={{ width: `${progress * 100}%` }}
                  />
                </span>
              </>
            )}
          </button>
        </>
      )}

      {documents.length === 0 ? (
        !canDraw && (
          <p className="text-muted-foreground text-sm">
            No PDFs on this board yet. The host can add one.
          </p>
        )
      ) : (
        <ul className="grid gap-1">
          {documents.map(([id, d]) => {
            const p = reading.get(id);
            const read = p ? Math.min(100, Math.round((countPages(p.read) / d.pages) * 100)) : 0;
            const cards = due.get(id) ?? 0;
            return (
              <li key={id} className="group flex items-center gap-1 rounded-lg hover:bg-accent">
                <button
                  type="button"
                  onClick={() => onOpen(id)}
                  className="flex min-w-0 flex-1 items-center gap-3 px-2.5 py-2 text-left"
                >
                  <FileText className="size-5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-sm">{d.name}</span>
                    <span className="block text-muted-foreground text-xs">
                      {d.pages} {d.pages === 1 ? 'page' : 'pages'} · {sizeOf(d.bytes)}
                      {p && ` · ${read}% read, on page ${p.last}`}
                      {cards > 0 && ` · ${cards} ${cards === 1 ? 'card' : 'cards'} to study`}
                    </span>
                    {p && (
                      <span
                        className="mt-1 block h-1 overflow-hidden rounded-full bg-muted"
                        role="progressbar"
                        aria-label={`${read}% read`}
                        aria-valuenow={read}
                      >
                        <span className="block h-full bg-brand" style={{ width: `${read}%` }} />
                      </span>
                    )}
                  </span>
                </button>
                {(isOwner || d.addedBy === meId) && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`More for ${d.name}`}
                        className="mr-1 opacity-60 group-hover:opacity-100"
                      >
                        <MoreHorizontal />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        variant="destructive"
                        onSelect={() =>
                          removePdf(boardId, doc, id, notebook).catch((err) =>
                            toast.error(
                              err instanceof Error ? err.message : 'Could not remove it.',
                            ),
                          )
                        }
                      >
                        <Trash2 /> Remove from board
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
