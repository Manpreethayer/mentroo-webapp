import { describe, expect, it } from 'vitest';
import { resolveFeatures } from '../src/features';

describe('release flags', () => {
  it('defaults to boards only and ignores unknown flags', () => {
    expect(Object.values(resolveFeatures('unknown')).some(Boolean)).toBe(false);
    expect(resolveFeatures()).toEqual(resolveFeatures(''));
  });
  it('keeps optional features independent and requires their parents', () => {
    expect(
      resolveFeatures('videoCalls,readingRooms,studyProgress,flashcards,audiencePages'),
    ).toEqual(resolveFeatures());
    expect(resolveFeatures('books,flashcards').flashcards).toBe(false);
    expect(resolveFeatures('audioCalls, books,privateNotes,flashcards')).toMatchObject({
      audioCalls: true,
      videoCalls: false,
      books: true,
      flashcards: true,
      studyProgress: false,
      readingRooms: false,
      recordings: false,
    });
    expect(resolveFeatures('recordings').recordings).toBe(true);
    expect(
      Object.values(
        resolveFeatures(
          'books,readingRooms,audioCalls,videoCalls,recordings,privateNotes,flashcards,studyProgress,audiencePages',
        ),
      ).every(Boolean),
    ).toBe(true);
  });
});
