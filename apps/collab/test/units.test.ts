import * as encoding from 'lib0/encoding';
import { describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { AWARENESS, BROADCAST_STATELESS, checkMessage } from '../src/messages';
import { parseName } from '../src/names';
import { pruneDeleted } from '../src/prune';
import { type LogRow, SessionLog } from '../src/session-log';

const edits = (n: number) => {
  const doc = new Y.Doc();
  const out: Uint8Array[] = [];
  doc.on('update', (u: Uint8Array) => out.push(u));
  for (let i = 0; i < n; i++) doc.getMap('m').set(`k${i % 5}`, i);
  return { doc, updates: out };
};
const replay = (rows: LogRow[]) => {
  const doc = new Y.Doc();
  for (const r of rows) Y.applyUpdate(doc, r.update);
  return doc.getMap('m').toJSON();
};
const gone = Object.assign(new Error('Failed query'), { cause: { code: '23503' } });

describe('SessionLog', () => {
  it('merges changes made close together, losing none', async () => {
    const rows: LogRow[] = [];
    const log = new SessionLog(async (r) => rows.push(...r), vi.fn());
    const { doc, updates } = edits(50);
    // A second of drawing.
    for (const [i, u] of updates.entries()) log.add('s', u, i * 20);
    await log.flush();
    expect(rows).toHaveLength(10);
    expect(replay(rows)).toEqual(doc.getMap('m').toJSON());
  });

  it('a deleted board does not stop anyone else being recorded', async () => {
    const rows: LogRow[] = [];
    const log = new SessionLog(async (r) => {
      if (r.some((x) => x.sessionId === 'deleted')) throw gone;
      rows.push(...r);
    }, vi.fn());
    log.add('deleted', new Uint8Array([1]), 0);
    log.add('fine', new Uint8Array([2]), 0);
    await log.flush();
    await log.flush();
    expect(rows.map((r) => r.sessionId)).toEqual(['fine']);
  });

  it('keeps everything, in order, while the database is down', async () => {
    const rows: LogRow[] = [];
    let down = true;
    const log = new SessionLog(async (r) => {
      if (down) throw new Error('connection refused');
      rows.push(...r);
    }, vi.fn());
    const { doc, updates } = edits(30);
    for (const [i, u] of updates.entries()) {
      log.add('s', u, i * 200);
      if (i % 10 === 0) await log.flush();
    }
    down = false;
    await log.flush();
    expect(rows.map((r) => r.at.getTime())).toEqual(updates.map((_, i) => i * 200));
    expect(replay(rows)).toEqual(doc.getMap('m').toJSON());
  });

  it('never writes two batches at once', async () => {
    let running = 0;
    let most = 0;
    const log = new SessionLog(async () => {
      most = Math.max(most, ++running);
      await new Promise((r) => setTimeout(r, 5));
      running--;
    }, vi.fn());
    for (let i = 0; i < 5; i++) {
      log.add('s', new Uint8Array([i]), i * 1000);
      void log.flush();
    }
    await log.flush();
    expect(most).toBe(1);
  });

  it('says so when it has to give up a session, so the board can be logged whole', async () => {
    const lost = vi.fn();
    const log = new SessionLog(() => Promise.reject(new Error('down')), lost, 100);
    log.add('big', new Uint8Array(200), 0);
    log.add('small', new Uint8Array(20), 0);
    await log.flush();
    expect(lost.mock.calls.map((c) => c[0])).toEqual(['big']);
  });
});

describe('checkMessage', () => {
  const message = (type: number, states: [number, number, unknown][] = []) => {
    const e = encoding.createEncoder();
    encoding.writeVarString(e, 'board');
    encoding.writeVarUint(e, type);
    const u = encoding.createEncoder();
    encoding.writeVarUint(u, states.length);
    for (const [id, clock, state] of states) {
      encoding.writeVarUint(u, id);
      encoding.writeVarUint(u, clock);
      encoding.writeVarString(u, JSON.stringify(state));
    }
    encoding.writeVarUint8Array(e, encoding.toUint8Array(u));
    return encoding.toUint8Array(e);
  };
  const me = { socketId: 'a', userId: 'asha', isOwner: false };
  const board = () => ({
    owners: new Map([[7, 'b']]),
    clock: (id: number) => (id === 7 ? 5 : undefined),
    isOpen: () => true,
  });
  const user = (id: string, owner = false) => ({ user: { id, owner } });

  it.each([
    ['broadcasts', message(BROADCAST_STATELESS)],
    ['posing as someone else', message(AWARENESS, [[1, 1, user('ravi')]])],
    ['claiming to be the host', message(AWARENESS, [[1, 1, user('asha', true)]])],
    ['changing another person’s state', message(AWARENESS, [[7, 6, user('asha')]])],
  ])('refuses %s', (_, data) => {
    expect(() => checkMessage(data, me, board())).toThrow('forbidden');
  });

  it.each([
    ['your own state', message(AWARENESS, [[1, 1, user('asha')]])],
    ['echoing what the server has', message(AWARENESS, [[7, 5, user('ravi')]])],
  ])('allows %s', (_, data) => {
    expect(() => checkMessage(data, me, board())).not.toThrow();
  });
});

it('drops shapes deleted over a day ago, and keeps the rest', () => {
  const doc = new Y.Doc();
  const els = doc.getMap('elements');
  const now = Date.now();
  els.set('old', { isDeleted: true, updated: now - 25 * 3600_000 });
  els.set('recent', { isDeleted: true, updated: now - 3600_000 });
  els.set('drawn long ago', { isDeleted: false, updated: 0 });
  expect(pruneDeleted(doc, now)).toBe(1);
  expect([...els.keys()]).toEqual(['recent', 'drawn long ago']);
});

describe('document names', () => {
  const board = '0b8e0c1e-5b7a-4a8e-9d2a-0f5a3c1d2e3f';
  const user = '6f1d2c3b-4a5e-4f6a-8b7c-9d0e1f2a3b4c';
  it('tell a board from a person’s notebook on a book, and refuse anything else', () => {
    expect(parseName(board)).toEqual({ kind: 'board', boardId: board });
    expect(parseName(`${board}.${user}`)).toEqual({
      kind: 'notebook',
      bookId: board,
      userId: user,
    });
    for (const bad of [
      '',
      'x',
      `${board}.`,
      `${board}.x`,
      `${board}.${user}.${user}`,
      `../${board}`,
    ])
      expect(parseName(bad)).toBeNull();
  });
});
