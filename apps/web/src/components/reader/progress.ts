/**
 * Where you were in each book, kept in this browser: "continue where I left off". Your own
 * place in the book, alone or on any board (others may be elsewhere in the same book). Your
 * notebook keeps it too, for your other devices.
 */
const key = (bookId: string) => `mentroo:book-page:${bookId}`;
const LAST = (boardId: string) => `mentroo:reading:${boardId}`;

export function lastPage(bookId: string) {
  if (typeof localStorage === 'undefined') return 1;
  const n = Number(localStorage.getItem(key(bookId)));
  return Number.isInteger(n) && n > 0 ? n : 1;
}

/** Whether this browser has a place for that book (else your notebook's, from elsewhere). */
export function hasSavedPage(bookId: string) {
  return typeof localStorage !== 'undefined' && localStorage.getItem(key(bookId)) !== null;
}

/** Remember the page; on a board, also which book you had open there. */
export function savePage(bookId: string, page: number, boardId?: string) {
  try {
    localStorage.setItem(key(bookId), String(page));
    if (boardId) localStorage.setItem(LAST(boardId), bookId);
  } catch {
    // Storage full or blocked: you just start at the beginning next time.
  }
}

/** The book you read last on this board. */
export function lastDocument(boardId: string) {
  if (typeof localStorage === 'undefined') return null;
  return localStorage.getItem(LAST(boardId));
}
