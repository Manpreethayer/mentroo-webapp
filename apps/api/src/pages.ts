import { z } from 'zod';
import { HttpError } from './app';

/**
 * Keyset pagination: a page ends at a (sort value, id) pair and the next page starts after it.
 * Unlike offsets this stays fast deep into a list and never skips or repeats a row when rows
 * are added meanwhile. The sort value is Postgres's own text for the timestamp, so it keeps
 * microseconds (a JS Date would round them off and break ties).
 */
const Cursor = z.tuple([z.string().min(1).max(64), z.uuid()]);

export const encodeCursor = (sort: string, id: string) =>
  Buffer.from(JSON.stringify([sort, id])).toString('base64url');

export function decodeCursor(cursor: string | undefined): [string, string] | null {
  if (!cursor) return null;
  try {
    return Cursor.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')));
  } catch {
    throw new HttpError(400, 'bad_request', 'That page link is not valid.');
  }
}

/** Fetch one row more than the page holds: if it's there, there's a next page. */
export function toPage<T>(rows: T[], limit: number, cursorOf: (last: T) => string) {
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  return { items, nextCursor: rows.length > limit && last ? cursorOf(last) : null };
}
