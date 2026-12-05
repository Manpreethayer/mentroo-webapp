import { describe, expect, it } from 'vitest';
import { schedule, whenDue } from '../src/lib/flashcards';
import { addPage, countPages, hasPage, parseRanges } from '../src/lib/page-ranges';

describe('reading progress', () => {
  it('keeps pages read as merged ranges', () => {
    let s = '';
    for (const p of [3, 1, 2, 7, 5, 6, 2]) s = addPage(s, p);
    expect(s).toBe('1-3,5-7');
    expect(countPages(s)).toBe(6);
    expect(hasPage(s, 4)).toBe(false);
    expect(hasPage(s, 6)).toBe(true);
    expect(addPage(s, 4)).toBe('1-7');
    expect(parseRanges('junk,4,9-8')).toEqual([
      [4, 4],
      [9, 9],
    ]);
  });
});

describe('flashcards', () => {
  const now = Date.UTC(2026, 0, 1);
  const day = 24 * 3600 * 1000;
  it('move up a box when right, back to the start when missed', () => {
    expect(schedule({ box: 0 }, 'good', now)).toEqual({ box: 1, due: now + day });
    expect(schedule({ box: 2 }, 'good', now)).toEqual({ box: 3, due: now + 7 * day });
    expect(schedule({ box: 2 }, 'easy', now)).toEqual({ box: 4, due: now + 16 * day });
    expect(schedule({ box: 5 }, 'easy', now).box).toBe(5);
    expect(schedule({ box: 3 }, 'hard', now)).toEqual({ box: 3, due: now + 3.5 * day });
    expect(schedule({ box: 4 }, 'again', now)).toEqual({ box: 0, due: now + 10 * 60 * 1000 });
  });
  it('say when a card comes back', () => {
    expect(whenDue(now, now)).toBe('now');
    expect(whenDue(now + 10 * 60 * 1000, now)).toBe('in 10 min');
    expect(whenDue(now + day, now)).toBe('tomorrow');
    expect(whenDue(now + 7 * day, now)).toBe('in 7 days');
  });
});
