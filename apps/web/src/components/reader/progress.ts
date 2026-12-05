/**
 * Where you were in each PDF, kept in this browser: "continue where I left off". Your own place,
 * not the board's (others may be elsewhere in the same book).
 */
const key = (boardId: string, documentId: string) => `mentroo:reading:${boardId}:${documentId}`;
const LAST = (boardId: string) => `mentroo:reading:${boardId}`;

export function lastPage(boardId: string, documentId: string) {
  if (typeof localStorage === 'undefined') return 1;
  const n = Number(localStorage.getItem(key(boardId, documentId)));
  return Number.isInteger(n) && n > 0 ? n : 1;
}

/** Whether this browser has a place for that PDF (else your notebook's, from elsewhere). */
export function hasSavedPage(boardId: string, documentId: string) {
  return (
    typeof localStorage !== 'undefined' && localStorage.getItem(key(boardId, documentId)) !== null
  );
}

export function savePage(boardId: string, documentId: string, page: number) {
  try {
    localStorage.setItem(key(boardId, documentId), String(page));
    localStorage.setItem(LAST(boardId), documentId);
  } catch {
    // Storage full or blocked: you just start at the beginning next time.
  }
}

/** The PDF you read last on this board. */
export function lastDocument(boardId: string) {
  if (typeof localStorage === 'undefined') return null;
  return localStorage.getItem(LAST(boardId));
}
