/**
 * Optional releases, shared by the web build and both Node services.
 * Empty means V1. Keep the public list identical across all three deployments.
 */
export function resolveFeatures(raw = '') {
  const enabled = new Set(raw.split(',').map((name) => name.trim()));
  const calls = enabled.has('audioCalls');
  const books = enabled.has('books');
  const recordings = enabled.has('recordings');
  const videoCalls = calls && enabled.has('videoCalls');
  const readingRooms = books && enabled.has('readingRooms');
  const privateNotes = books && enabled.has('privateNotes');
  const flashcards = privateNotes && enabled.has('flashcards');
  const studyProgress = books && enabled.has('studyProgress');
  // The original marketing pages describe the whole product.
  const fullProduct = videoCalls && recordings && readingRooms && flashcards && studyProgress;
  return {
    audioCalls: calls,
    videoCalls,
    recordings,
    books,
    readingRooms,
    privateNotes,
    flashcards,
    studyProgress,
    audiencePages: fullProduct && enabled.has('audiencePages'),
  } as const;
}

export const FEATURES = resolveFeatures(process.env.NEXT_PUBLIC_MENTROO_FEATURES);
