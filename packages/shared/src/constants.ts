/*
 * Plain values, apart from the schemas: pages that only need a number shouldn't download zod.
 */

export const LIMITS = {
  /** A session started by a guest (no account) ends after this. */
  guestSessionMs: 60 * 60 * 1000,
  /** A guest's board is deleted this long after it was made, unless they sign in. */
  guestBoardTtlMs: 7 * 24 * 60 * 60 * 1000,
  /** Free plan: saved boards per account. */
  freeBoards: 3,
  /** On a board at once. The host always gets in. */
  peoplePerBoard: 100,
  /** How long a deleted board can still be restored before it's erased for good. */
  deletedBoardDays: 30,
  displayName: 40,
  boardTitle: 80,
  imageBytes: 10 * 1024 * 1024,
  audioChunkBytes: 4 * 1024 * 1024,
  /** A book (PDF). Big scanned textbooks fit; the browser uploads it straight to storage. */
  documentBytes: 500 * 1024 * 1024,
  /** Books brought onto one board at a time. */
  documentsPerBoard: 30,
  documentName: 120,
  /** Boards and books in the sidebar's Recent (the rest are on their own pages). */
  recents: 50,
  /** Books in one person's library, and the space they may take together. */
  booksPerUser: 500,
  libraryBytes: 10 * 1024 * 1024 * 1024,
  /** A board's preview on its card. */
  previewBytes: 300 * 1024,
  /** A book's cover: page one, small. */
  coverBytes: 400 * 1024,
} as const;

/**
 * A person's own notebook on a book: a Yjs doc, named `<bookId>.<userId>`, that only they can
 * open (see `notebookName`). The same whether they read alone or on a board.
 */
export const NOTEBOOK = {
  /** Y.Map<markId, ReaderMark>: marks only you see. */
  marks: 'marks',
  /** Y.Map<documentId, ReadingProgress>. */
  progress: 'progress',
  /** Y.Map<cardId, Flashcard>. */
  cards: 'cards',
  /** Y.Map<bookmarkId, ReaderBookmark>: yours, where you can't add to the board's. */
  bookmarks: 'bookmarks',
} as const;

export const notebookName = (bookId: string, userId: string) => `${bookId}.${userId}`;

/** The Yjs document layout every client and the server agree on. */
export const DOC = {
  /** Y.Map<elementId, ExcalidrawElement as JSON> */
  elements: 'elements',
  /** Y.Map<fileId, { mimeType, created }> — bytes are fetched from the API. */
  files: 'files',
  /** Y.Map<bookId, DocumentMeta>: books brought onto the board (the API keeps who may read them). */
  documents: 'documents',
  /** Y.Map<markId, ReaderMark>: highlights and pen marks on PDF pages, everyone's. */
  marks: 'marks',
  /** Y.Map<bookmarkId, ReaderBookmark>: named pages, shared by everyone on the board. */
  bookmarks: 'bookmarks',
  /**
   * Y.Map<'host', ReaderPosition>: the page the host is reading. Kept in the doc (not only in
   * presence) so a recording shows the reading too.
   */
  reading: 'reading',
} as const;
