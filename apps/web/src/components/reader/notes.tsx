'use client';

import type { ReaderMark } from '@mentroo/shared';
import { FEATURES, LIMITS } from '@mentroo/shared/constants';
import { Copy, Download, Layers, Lock, NotebookPen, Trash2, Users, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { LimitedTextarea } from '@/components/ui/limited-input';
import { cn } from '@/lib/utils';
import { COLORS } from './colors';

export function ColorDots({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (c: string) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset className="flex items-center gap-1 px-0.5" aria-label="Colour" disabled={disabled}>
      {COLORS.map((c) => (
        <button
          key={c.value}
          type="button"
          aria-label={c.name}
          aria-pressed={c.value === value}
          title={c.name}
          onClick={() => onChange(c.value)}
          className={cn(
            'size-5 rounded-full border border-black/15 ring-offset-2 ring-offset-card transition-transform hover:scale-110 disabled:hover:scale-100 dark:border-white/25',
            c.value === value && 'ring-2 ring-foreground/70',
          )}
          style={{ background: c.value }}
        />
      ))}
    </fieldset>
  );
}

const day = (at: number) =>
  new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

/**
 * A highlight, opened by clicking it: its words, your note, its colour; make a flashcard of it,
 * or remove it. Shared highlights are read-only for people who can't draw on the board.
 */
export function MarkCard({
  mark,
  isPrivate,
  canEdit,
  meId,
  onChange,
  onDelete,
  onFlashcard,
  onClose,
}: {
  mark: ReaderMark;
  isPrivate: boolean;
  canEdit: boolean;
  meId: string;
  onChange: (patch: Partial<ReaderMark>) => void;
  onDelete: () => void;
  onFlashcard: () => void;
  onClose: () => void;
}) {
  const [note, setNote] = useState(mark.note ?? '');
  const saved = useRef(mark.note ?? '');
  // Someone else edited it meanwhile: show theirs unless you're typing.
  const typing = useRef(false);
  useEffect(() => {
    if (!typing.current) setNote(mark.note ?? '');
    saved.current = mark.note ?? '';
  }, [mark.note]);
  const save = () => {
    typing.current = false;
    const v = note.trim();
    if (v !== saved.current) onChange({ note: v || undefined });
  };
  useEffect(() => {
    if (!typing.current) return;
    const t = setTimeout(save, 800);
    return () => clearTimeout(t);
  });

  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) onClose();
    };
    // After the click that opened it.
    const t = setTimeout(() => document.addEventListener('pointerdown', away, true), 0);
    return () => {
      clearTimeout(t);
      document.removeEventListener('pointerdown', away, true);
    };
  }, [onClose]);

  const who = mark.by === meId ? 'You' : (mark.name ?? 'Someone');
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Escape closes the card
    <div
      ref={box}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          save();
          onClose();
        }
      }}
      onPointerUp={(e) => e.stopPropagation()}
      className="z-20 w-72 rounded-xl border bg-popover p-3 text-popover-foreground shadow-xl"
    >
      <div className="mb-2 flex items-center gap-2 text-muted-foreground text-xs">
        {isPrivate ? <Lock className="size-3.5" /> : <Users className="size-3.5" />}
        <span className="min-w-0 flex-1 truncate">
          {isPrivate ? 'Only you see this' : `${who} · ${day(mark.at)}`}
        </span>
        <button
          type="button"
          aria-label="Close"
          onClick={() => {
            save();
            onClose();
          }}
          className="rounded p-0.5 hover:bg-accent hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      </div>
      {mark.text && (
        <blockquote
          className="mb-2 line-clamp-4 border-l-4 pl-2 text-sm"
          style={{ borderColor: mark.color }}
        >
          {mark.text}
        </blockquote>
      )}
      {canEdit ? (
        <LimitedTextarea
          limit={LIMITS.note}
          autoFocus={!mark.note}
          value={note}
          onValueChange={(value) => {
            typing.current = true;
            setNote(value);
          }}
          onBlur={save}
          rows={3}
          placeholder="Add a note…"
          className="max-h-[35dvh] w-full resize-y rounded-md border bg-background px-2 py-1.5 text-base md:text-sm outline-none focus:ring-2 focus:ring-ring"
        />
      ) : (
        mark.note && <p className="whitespace-pre-wrap text-sm">{mark.note}</p>
      )}
      <div className="mt-2 flex items-center gap-1">
        {canEdit && <ColorDots value={mark.color} onChange={(color) => onChange({ color })} />}
        <span className="flex-1" />
        {FEATURES.flashcards && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Flashcard"
            title="Flashcard"
            onClick={onFlashcard}
          >
            <Layers />
          </Button>
        )}
        {canEdit && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Remove"
            title="Remove"
            onClick={onDelete}
          >
            <Trash2 />
          </Button>
        )}
      </div>
    </div>
  );
}

type Filter = 'all' | 'mine' | 'notes';

/** Highlights and notes in a PDF as Markdown, page by page. */
export function notesMarkdown(title: string, items: [string, ReaderMark][]) {
  const lines = [`# ${title}`, '', 'Highlights and notes from Mentroo', ''];
  let page = 0;
  for (const [, m] of items) {
    if (m.page !== page) {
      page = m.page;
      lines.push(`## Page ${page}`, '');
    }
    if (m.text) lines.push(...m.text.split('\n').map((l) => `> ${l}`), '');
    else lines.push('> (highlight)', '');
    if (m.note) lines.push(m.note, '');
  }
  return `${lines.join('\n').trim()}\n`;
}

/** Highlights first by page, then down the page. */
export const byPosition = (a: ReaderMark, b: ReaderMark) =>
  a.page - b.page || (a.rects?.[0]?.[1] ?? 0) - (b.rects?.[0]?.[1] ?? 0);

/**
 * Every highlight in this PDF with its note: yours and everyone's, or just yours. Click one to
 * go to it. Export as Markdown, or copy as text.
 */
export function NotesTab({
  title,
  marks,
  privateIds,
  meId,
  onOpen,
}: {
  title: string;
  marks: [string, ReaderMark][];
  privateIds: Set<string>;
  meId: string;
  onOpen: (id: string, page: number) => void;
}) {
  const [filter, setFilter] = useState<Filter>('all');
  const items = useMemo(
    () =>
      marks
        .filter(([id, m]) => {
          if (m.kind !== 'highlight') return false;
          if (filter === 'mine') return m.by === meId || privateIds.has(id);
          if (filter === 'notes') return Boolean(m.note);
          return true;
        })
        .sort((a, b) => byPosition(a[1], b[1])),
    [marks, filter, meId, privateIds],
  );

  const exportMd = () => {
    const blob = new Blob([notesMarkdown(title, items)], { type: 'text/markdown' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${title} – notes.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(notesMarkdown(title, items));
      toast.success('Notes copied');
    } catch {
      toast.error('Copying was blocked. Use Download instead.');
    }
  };

  const filters: [Filter, string][] = [
    ['all', 'All'],
    ['mine', 'Mine'],
    ['notes', 'With notes'],
  ];
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-1 p-2">
        <div className="flex flex-1 gap-0.5 rounded-md bg-muted p-0.5">
          {filters.map(([f, label]) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
              className={cn(
                'flex-1 rounded px-1 py-0.5 text-xs',
                filter === f ? 'bg-background font-medium shadow-xs' : 'text-muted-foreground',
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Export notes"
              disabled={!items.length}
            >
              <Download />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={exportMd}>
              <Download /> Download
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void copy()}>
              <Copy /> Copy
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {items.length === 0 ? (
        <p className="flex flex-col items-center gap-2 p-4 text-center text-muted-foreground text-sm">
          <NotebookPen className="size-5" />
          {filter === 'notes'
            ? 'No notes yet. Click a highlight to add one.'
            : 'No highlights yet. Pick the highlighter and select some text.'}
        </p>
      ) : (
        <ul className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
          {items.map(([id, m]) => (
            <li key={id}>
              <button
                type="button"
                onClick={() => onOpen(id, m.page)}
                className="w-full rounded-md px-2 py-1.5 text-left text-xs hover:bg-accent"
              >
                <span className="mb-0.5 flex items-center gap-1 text-muted-foreground">
                  <span className="size-2 rounded-full" style={{ background: m.color }} />
                  Page {m.page}
                  {privateIds.has(id) && <Lock className="size-3" aria-label="Only you" />}
                  {!privateIds.has(id) && m.by !== meId && m.name && (
                    <span className="truncate">· {m.name}</span>
                  )}
                </span>
                <span className="line-clamp-3 text-sm">{m.text ?? 'Highlight'}</span>
                {m.note && (
                  <span className="mt-1 line-clamp-3 block rounded bg-muted px-1.5 py-1 text-foreground">
                    {m.note}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
