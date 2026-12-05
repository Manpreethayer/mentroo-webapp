import { DOC, type DocumentMeta, type ReaderMark, type ReaderPosition } from '@mentroo/shared';
import type * as Y from 'yjs';

export interface ReplayReading {
  doc: string;
  page: number;
  full: boolean;
  name: string;
  marks: [string, ReaderMark][];
}

/** What the host was reading at this point of a recording (null: the reader was closed). */
export function readingAt(doc: Y.Doc): ReplayReading | null {
  const at = doc.getMap<ReaderPosition>(DOC.reading).get('host');
  if (!at?.open) return null;
  const meta = doc.getMap<DocumentMeta>(DOC.documents).get(at.doc);
  const marks: [string, ReaderMark][] = [];
  for (const [id, m] of doc.getMap<ReaderMark>(DOC.marks).entries())
    if (m.doc === at.doc && m.page === at.page) marks.push([id, m]);
  marks.sort((a, b) => a[1].at - b[1].at);
  return { doc: at.doc, page: at.page, full: Boolean(at.full), name: meta?.name ?? 'PDF', marks };
}

/** Two readings look the same on screen (so a replay tick that changed nothing here is free). */
export const sameReading = (a: ReplayReading | null, b: ReplayReading | null) =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.doc === b.doc &&
    a.page === b.page &&
    a.full === b.full &&
    a.marks.length === b.marks.length &&
    a.marks.every(([id], i) => id === b.marks[i]?.[0]));
