'use client';

import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react';
import { type PointerEvent, type ReactNode, useState } from 'react';
import { Button } from '@/components/ui/button';

interface Props<T> {
  items: T[];
  identify: (item: T) => string;
  label: (item: T) => string;
  group?: (item: T) => boolean;
  onChange: (items: T[]) => void;
  children: (item: T) => ReactNode;
}

// Commit only on drop. Moving a captured DOM node during a drag can lose
// pointer capture on touch screens and autosave a partially reordered list.
export function OrderedList<T>({ items, identify, label, group, onChange, children }: Props<T>) {
  const [target, setTarget] = useState<number>();
  const [message, setMessage] = useState('');
  if (!items.length) return null;

  function canMove(item: T, index: number) {
    const other = items[index];
    return other !== undefined && group?.(item) === group?.(other);
  }
  function move(item: T, from: number, to: number) {
    if (from === to || !canMove(item, to)) return;
    const next = [...items];
    next.splice(from, 1);
    next.splice(to, 0, item);
    onChange(next);
    setMessage(`${label(item)} moved to position ${to + 1} of ${items.length}.`);
  }
  function rowAt(e: PointerEvent<HTMLButtonElement>) {
    const row = document
      .elementFromPoint(e.clientX, e.clientY)
      ?.closest<HTMLElement>('[data-order]');
    if (!row || row.parentElement !== e.currentTarget.closest('[data-order]')?.parentElement)
      return -1;
    return Number(row.dataset.order);
  }
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {items.map((item, i) => {
        const name = label(item);
        const movable = canMove(item, i - 1) || canMove(item, i + 1);
        return (
          <div
            key={identify(item)}
            data-order={i}
            data-target={target === i || undefined}
            className="flex min-w-0 items-center rounded-xl border bg-background p-1.5 data-target:bg-secondary data-target:ring-2 data-target:ring-brand"
          >
            {movable && (
              <Button
                variant="ghost"
                size="icon"
                className="h-11 cursor-grab touch-none active:cursor-grabbing"
                aria-label={`Move ${name}`}
                onPointerDown={(e) => {
                  if (e.isPrimary && e.button === 0) e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerMove={(e) => {
                  if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
                  const over = rowAt(e);
                  setTarget(i !== over && canMove(item, over) ? over : undefined);
                }}
                onPointerUp={(e) => {
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) move(item, i, rowAt(e));
                  setTarget(undefined);
                }}
                onLostPointerCapture={() => setTarget(undefined)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                    e.preventDefault();
                    move(item, i, i + (e.key === 'ArrowUp' ? -1 : 1));
                  }
                }}
              >
                <GripVertical />
              </Button>
            )}
            {children(item)}
            {movable && (
              <>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-11"
                  aria-label={`Move ${name} up`}
                  disabled={!canMove(item, i - 1)}
                  onClick={() => move(item, i, i - 1)}
                >
                  <ArrowUp />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-11"
                  aria-label={`Move ${name} down`}
                  disabled={!canMove(item, i + 1)}
                  onClick={() => move(item, i, i + 1)}
                >
                  <ArrowDown />
                </Button>
              </>
            )}
          </div>
        );
      })}
      <span className="sr-only" role="status">
        {message}
      </span>
    </div>
  );
}
