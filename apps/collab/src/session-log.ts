import * as Y from 'yjs';

export interface LogRow {
  sessionId: string;
  at: Date;
  update: Uint8Array;
}

interface Entry {
  sessionId: string;
  at: number;
  parts: Uint8Array[];
  bytes: number;
}

/** Changes this close together become one row. Short enough that a replayed stroke looks smooth. */
const MERGE_MS = 100;
const ROWS_PER_WRITE = 500;
/** Held in memory while the database is unreachable. Past this, the fullest session is given up on. */
const MAX_PENDING_BYTES = 64 * 1024 * 1024;

/** The row points at a session that no longer exists (its board was deleted). */
const isGone = (err: unknown) => {
  const e = err as { code?: string; cause?: { code?: string } };
  return (e?.code ?? e?.cause?.code) === '23503';
};

/**
 * What sessions record, on its way to the database: in order, in batches, never one query per
 * stroke. One write runs at a time, so a slow database can't put changes out of order, and a
 * session that can't be written can't hold up anyone else's.
 */
export class SessionLog {
  private pending: Entry[] = [];
  private pendingBytes = 0;
  /** The newest entry per session, still open for merging. */
  private open = new Map<string, Entry>();
  private writing: Promise<void> = Promise.resolve();

  constructor(
    private write: (rows: LogRow[]) => Promise<unknown>,
    /** Changes were lost: the caller should log the board's whole state so the replay recovers. */
    private onLost: (sessionId: string, err: unknown) => void,
    private maxBytes = MAX_PENDING_BYTES,
  ) {}

  add(sessionId: string, update: Uint8Array, at = Date.now()) {
    const last = this.open.get(sessionId);
    if (last && at - last.at < MERGE_MS) {
      last.parts.push(update);
      last.bytes += update.byteLength;
    } else {
      const entry = { sessionId, at, parts: [update], bytes: update.byteLength };
      this.pending.push(entry);
      this.open.set(sessionId, entry);
    }
    this.pendingBytes += update.byteLength;
  }

  /** Writes everything added so far. */
  flush(): Promise<void> {
    this.writing = this.writing.then(() => this.drain());
    return this.writing;
  }

  private async drain() {
    while (this.pending.length) {
      const batch = this.pending.splice(0, ROWS_PER_WRITE);
      this.open.clear();
      for (const e of batch) this.pendingBytes -= e.bytes;
      const left = await this.save(batch);
      if (!left.length) continue;
      // The database is down: keep them, in order, and try again on the next flush.
      this.pending = left.concat(this.pending);
      for (const e of left) this.pendingBytes += e.bytes;
      this.shed();
      return;
    }
  }

  /** Returns what couldn't be written and is worth trying again. */
  private async save(batch: Entry[]): Promise<Entry[]> {
    try {
      await this.write(batch.map(toRow));
      return [];
    } catch (err) {
      if (!isGone(err)) return batch;
    }
    // One deleted board would fail the whole batch: write each session on its own.
    const left: Entry[] = [];
    for (const id of new Set(batch.map((e) => e.sessionId))) {
      const own = batch.filter((e) => e.sessionId === id);
      try {
        await this.write(own.map(toRow));
      } catch (err) {
        if (!isGone(err)) left.push(...own);
      }
    }
    return left;
  }

  private shed() {
    while (this.pendingBytes > this.maxBytes) {
      const sizes = new Map<string, number>();
      for (const e of this.pending) sizes.set(e.sessionId, (sizes.get(e.sessionId) ?? 0) + e.bytes);
      const biggest = [...sizes].sort((a, b) => b[1] - a[1])[0];
      if (!biggest) return;
      const [id, bytes] = biggest;
      this.pending = this.pending.filter((e) => e.sessionId !== id);
      this.open.delete(id);
      this.pendingBytes -= bytes;
      this.onLost(id, new Error('too many unsaved changes'));
      // onLost logs the whole board again; if that alone is over the limit, stop here.
      if (sizes.size === 1) return;
    }
  }
}

const toRow = (e: Entry): LogRow => ({
  sessionId: e.sessionId,
  at: new Date(e.at),
  update: e.parts.length === 1 ? (e.parts[0] as Uint8Array) : Y.mergeUpdates(e.parts),
});
