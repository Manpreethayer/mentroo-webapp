'use client';

import { type Flashcard, NOTEBOOK } from '@mentroo/shared';
import { fitsText, LIMITS } from '@mentroo/shared/constants';
import { Layers, Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type * as Y from 'yjs';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { LimitedTextarea } from '@/components/ui/limited-input';
import { type Grade, isDue, schedule, whenDue } from '@/lib/flashcards';
import { cn } from '@/lib/utils';
import { useYMap } from './use-ymap';

/** A card being written: new (from a highlight, or blank), or one to edit. */
export interface CardDraft {
  id?: string;
  doc: string;
  page: number;
  mark?: string;
  front: string;
  back: string;
}

/** The flashcards for one PDF, in your notebook. */
export function useCards(notebook: Y.Doc | null, documentId: string) {
  const all = useYMap<Flashcard>(notebook, NOTEBOOK.cards);
  return useMemo(
    () => all.filter(([, c]) => c.doc === documentId).sort((a, b) => a[1].page - b[1].page),
    [all, documentId],
  );
}

export function saveCard(notebook: Y.Doc, draft: CardDraft) {
  const cards = notebook.getMap<Flashcard>(NOTEBOOK.cards);
  const was = draft.id ? cards.get(draft.id) : undefined;
  const id = draft.id ?? crypto.randomUUID();
  cards.set(id, {
    doc: draft.doc,
    page: draft.page,
    ...(draft.mark && { mark: draft.mark }),
    front: draft.front.trim(),
    back: draft.back.trim(),
    box: was?.box ?? 0,
    due: was?.due ?? Date.now(),
    created: was?.created ?? Date.now(),
  });
}

/** Write or edit a card: a question on the front, the answer (the highlight) on the back. */
export function CardEditor({
  draft,
  onSave,
  onClose,
}: {
  draft: CardDraft | null;
  onSave: (d: CardDraft) => void;
  onClose: () => void;
}) {
  const [front, setFront] = useState('');
  const [back, setBack] = useState('');
  useEffect(() => {
    setFront(draft?.front ?? '');
    setBack(draft?.back ?? '');
  }, [draft]);
  const tooLong =
    !fitsText(front, LIMITS.flashcardQuestion) || !fitsText(back, LIMITS.flashcardAnswer);
  const canSave = !tooLong && !!front.trim() && !!back.trim();
  return (
    <Dialog open={Boolean(draft)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
        <form
          className="grid gap-4"
          // Ctrl/⌘+Enter saves from either box.
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              e.currentTarget.requestSubmit();
            }
          }}
          onSubmit={(e) => {
            e.preventDefault();
            if (!draft || !canSave) return;
            onSave({ ...draft, front, back });
            onClose();
          }}
        >
          <DialogHeader>
            <DialogTitle>{draft?.id ? 'Edit flashcard' : 'New flashcard'}</DialogTitle>
            <DialogDescription>
              Only you see your flashcards. They come back when it’s time to go over them again.
            </DialogDescription>
          </DialogHeader>
          <label htmlFor="flashcard-Question" className="grid gap-1.5 text-sm">
            <span className="font-medium">Question</span>
            <LimitedTextarea
              counterAbove
              id="flashcard-Question"
              limit={LIMITS.flashcardQuestion}
              autoFocus
              required
              rows={2}
              value={front}
              onValueChange={setFront}
              placeholder="What do plants release as a by-product?"
              className="max-h-[30dvh] resize-y rounded-md border bg-background px-2.5 py-2 outline-none focus:ring-2 focus:ring-ring"
            />
          </label>
          <label htmlFor="flashcard-Answer" className="grid gap-1.5 text-sm">
            <span className="font-medium">Answer</span>
            <LimitedTextarea
              counterAbove
              id="flashcard-Answer"
              limit={LIMITS.flashcardAnswer}
              required
              rows={4}
              value={back}
              onValueChange={setBack}
              className="max-h-[30dvh] resize-y rounded-md border bg-background px-2.5 py-2 outline-none focus:ring-2 focus:ring-ring"
            />
          </label>
          {tooLong && (
            <p className="text-sm text-device" role="status">
              Shorten fields marked “over” before saving this card.
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!canSave}>
              Save card{' '}
              <kbd className="ml-1 hidden font-sans text-[11px] opacity-70 sm:inline">⌘↵</kbd>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Your flashcards for this PDF: how many are due, study them, edit or remove one. */
export function CardsTab({
  cards,
  onNew,
  onEdit,
  onDelete,
  onStudy,
  onGo,
}: {
  cards: [string, Flashcard][];
  onNew: () => void;
  onEdit: (id: string) => void;
  onDelete: (id: string) => void;
  onStudy: () => void;
  onGo: (page: number) => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const due = cards.filter(([, c]) => isDue(c, now)).length;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="grid gap-1.5 p-2">
        <Button size="sm" onClick={onStudy} disabled={!due}>
          <Layers /> {due ? `Study ${due} ${due === 1 ? 'card' : 'cards'}` : 'Nothing due'}
        </Button>
        <Button size="sm" variant="outline" onClick={onNew}>
          <Plus /> New card
        </Button>
      </div>
      {cards.length === 0 ? (
        <p className="p-4 text-center text-muted-foreground text-sm">
          No flashcards yet. Click a highlight and choose Make a flashcard, or start a blank one.
        </p>
      ) : (
        <ul className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
          {cards.map(([id, c]) => (
            <li key={id} className="group flex items-start gap-1 rounded-md hover:bg-accent">
              <button
                type="button"
                onClick={() => onGo(c.page)}
                className="min-w-0 flex-1 px-2 py-1.5 text-left text-xs"
              >
                <span className="mb-0.5 block text-muted-foreground">
                  Page {c.page} · {isDue(c, now) ? 'due now' : whenDue(c.due, now)}
                </span>
                <span className="line-clamp-2 text-sm">{c.front}</span>
              </button>
              <span className="flex shrink-0 py-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
                <button
                  type="button"
                  aria-label="Edit card"
                  onClick={() => onEdit(id)}
                  className="rounded p-1 text-muted-foreground hover:text-foreground"
                >
                  <Pencil className="size-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Delete card"
                  onClick={() => onDelete(id)}
                  className="rounded p-1 text-muted-foreground hover:text-foreground"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const GRADES: { grade: Grade; label: string; key: string; className: string }[] = [
  { grade: 'again', label: 'Again', key: '1', className: 'text-destructive' },
  { grade: 'hard', label: 'Hard', key: '2', className: '' },
  { grade: 'good', label: 'Good', key: '3', className: '' },
  {
    grade: 'easy',
    label: 'Easy',
    key: '4',
    className: 'text-brand-foreground bg-brand hover:bg-brand/90',
  },
];

/**
 * Going over the cards that are due: read the question, think, show the answer, say how it
 * went (keys 1–4; Space shows the answer). A missed card comes back in this sitting.
 */
export function StudyDialog({
  open,
  notebook,
  cards,
  title,
  onGo,
  onClose,
}: {
  open: boolean;
  notebook: Y.Doc | null;
  cards: [string, Flashcard][];
  title: string;
  onGo: (page: number) => void;
  onClose: () => void;
}) {
  // The sitting's queue is fixed when it starts (and missed cards go to its end).
  const [queue, setQueue] = useState<string[]>([]);
  const [shown, setShown] = useState(false);
  const [done, setDone] = useState(0);
  // Only when a sitting starts: the cards change as you answer them.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    if (!open) return;
    const now = Date.now();
    setQueue(
      cards
        .filter(([, c]) => isDue(c, now))
        .sort((a, b) => a[1].due - b[1].due)
        .map(([id]) => id),
    );
    setShown(false);
    setDone(0);
  }, [open]);

  const id = queue[0];
  const card = cards.find(([k]) => k === id)?.[1];
  const answer = (grade: Grade) => {
    if (!notebook || !id || !card) return;
    const next = schedule(card, grade, Date.now());
    notebook.getMap<Flashcard>(NOTEBOOK.cards).set(id, { ...card, ...next });
    setQueue((q) => (grade === 'again' ? [...q.slice(1), id] : q.slice(1)));
    if (grade !== 'again') setDone((n) => n + 1);
    setShown(false);
  };

  const nextDue = useMemo(() => {
    const later = cards.map(([, c]) => c.due).filter((d) => d > Date.now());
    return later.length ? Math.min(...later) : null;
  }, [cards]);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className="sm:max-w-lg"
        onKeyDown={(e) => {
          if (!card) return;
          if (!shown && (e.key === ' ' || e.key === 'Enter')) {
            e.preventDefault();
            setShown(true);
          }
          const g = shown && GRADES.find((x) => x.key === e.key);
          if (g) answer(g.grade);
        }}
      >
        <DialogHeader>
          <DialogTitle>Flashcards</DialogTitle>
          <DialogDescription className="truncate">
            {title}
            {card && ` · ${done} done, ${queue.length} to go`}
          </DialogDescription>
        </DialogHeader>
        {card ? (
          <div className="grid gap-4">
            <div className="grid min-h-48 place-items-center rounded-xl border bg-card p-6 text-center">
              <div className="grid gap-4">
                <p className="whitespace-pre-wrap font-medium text-lg">{card.front}</p>
                {shown && (
                  <>
                    <hr />
                    <p className="whitespace-pre-wrap text-muted-foreground">{card.back}</p>
                    <button
                      type="button"
                      onClick={() => {
                        onGo(card.page);
                        onClose();
                      }}
                      className="text-muted-foreground text-xs underline-offset-2 hover:underline"
                    >
                      From page {card.page}
                    </button>
                  </>
                )}
              </div>
            </div>
            {shown ? (
              <div className="grid grid-cols-4 gap-2">
                {GRADES.map((g) => (
                  <Button
                    key={g.grade}
                    variant="outline"
                    className={cn('flex-col gap-0 py-6', g.className)}
                    onClick={() => answer(g.grade)}
                  >
                    {g.label}
                    <span className="font-normal text-[11px] opacity-70">
                      {g.grade === 'again' ? 'soon' : whenDue(schedule(card, g.grade, 0).due, 0)}
                    </span>
                  </Button>
                ))}
              </div>
            ) : (
              <Button onClick={() => setShown(true)}>Show answer</Button>
            )}
          </div>
        ) : (
          <div className="grid gap-3 py-6 text-center">
            <p className="font-medium text-lg">
              {done ? `Done: ${done} ${done === 1 ? 'card' : 'cards'} gone over` : 'Nothing due'}
            </p>
            <p className="text-muted-foreground text-sm">
              {nextDue ? `The next one comes back ${whenDue(nextDue, Date.now())}.` : ''}
            </p>
            <Button className="mx-auto" onClick={onClose}>
              Back to reading
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
