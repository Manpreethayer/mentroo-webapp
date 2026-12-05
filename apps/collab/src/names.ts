import { z } from 'zod';

/**
 * Two kinds of document: a board (named by its id), and a person's notebook on a board
 * (`<boardId>.<userId>`: their private marks, progress and flashcards), which only they open.
 */
type DocName =
  | { kind: 'board'; boardId: string }
  | { kind: 'notebook'; boardId: string; userId: string };
const Id = z.uuid();

export function parseName(name: string): DocName | null {
  const [boardId, userId, ...rest] = name.split('.');
  if (rest.length || !Id.safeParse(boardId).success) return null;
  if (userId === undefined) return { kind: 'board', boardId: boardId as string };
  if (!Id.safeParse(userId).success) return null;
  return { kind: 'notebook', boardId: boardId as string, userId };
}
