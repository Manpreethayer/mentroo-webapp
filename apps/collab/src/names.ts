import { z } from 'zod';

/**
 * Two kinds of document: a board (named by its id), and a person's notebook on a book
 * (`<bookId>.<userId>`: their private marks, notes, progress and flashcards), which only they
 * open.
 */
type DocName =
  | { kind: 'board'; boardId: string }
  | { kind: 'notebook'; bookId: string; userId: string };
const Id = z.uuid();

export function parseName(name: string): DocName | null {
  const [id, userId, ...rest] = name.split('.');
  if (rest.length || !Id.safeParse(id).success) return null;
  if (userId === undefined) return { kind: 'board', boardId: id as string };
  if (!Id.safeParse(userId).success) return null;
  return { kind: 'notebook', bookId: id as string, userId };
}
