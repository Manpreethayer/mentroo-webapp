import type { Flashcard } from '@mentroo/shared';

/** How you did: missed it, got it with effort, got it, knew it at once. */
export type Grade = 'again' | 'hard' | 'good' | 'easy';

const DAY = 24 * 60 * 60 * 1000;
/** Days until a card in each box comes back (a Leitner system: boxes 0 to 5). */
export const INTERVAL_DAYS = [0, 1, 3, 7, 16, 35] as const;
const TOP = INTERVAL_DAYS.length - 1;

/**
 * When a card comes back. A miss starts it again (in ten minutes, this sitting); "hard" keeps
 * its box and comes back sooner; "good" moves it up a box; "easy" two.
 */
export function schedule(
  card: Pick<Flashcard, 'box'>,
  grade: Grade,
  now: number,
): { box: number; due: number } {
  if (grade === 'again') return { box: 0, due: now + 10 * 60 * 1000 };
  const box = grade === 'hard' ? card.box : Math.min(TOP, card.box + (grade === 'easy' ? 2 : 1));
  const days = grade === 'hard' ? Math.max(0.5, INTERVAL_DAYS[box] / 2) : INTERVAL_DAYS[box];
  return { box, due: now + Math.max(days, 0.5) * DAY };
}

export const isDue = (card: Pick<Flashcard, 'due'>, now: number) => card.due <= now;

/** "in 3 days", "tomorrow", "in 10 minutes": when a card comes back. */
export function whenDue(due: number, now: number) {
  const ms = due - now;
  if (ms <= 0) return 'now';
  const min = Math.round(ms / 60_000);
  if (min < 60) return `in ${min} min`;
  const h = Math.round(ms / 3_600_000);
  if (h < 24) return `in ${h} h`;
  const d = Math.round(ms / DAY);
  return d === 1 ? 'tomorrow' : `in ${d} days`;
}
