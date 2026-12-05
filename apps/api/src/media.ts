import { randomUUID } from 'node:crypto';
import type { Redis } from 'ioredis';
import { type Sfu, SfuError } from './sfu';

/**
 * Board calls on the Cloudflare SFU. The SFU holds one session per participant and knows
 * nothing about boards; Redis records which board and user each SFU session belongs to, so a
 * session can only pull tracks from people on the same board. One-writer locks per SFU session
 * keep changes in order, as Cloudflare requires (same pattern as Grinzu rooms).
 */
export interface BoardMedia {
  readonly sfu: Sfu;
  register(sessionId: string, owner: SessionOwner): Promise<void>;
  owner(sessionId: string): Promise<SessionOwner | null>;
  owners(sessionIds: string[]): Promise<Map<string, SessionOwner>>;
  withSession<T>(sessionId: string, fn: () => Promise<T>): Promise<T>;
}

export interface SessionOwner {
  boardId: string;
  userId: string;
}

export class SessionBusyError extends Error {}

const LOCK_MS = 8000;
const WAIT_MS = 6000;
/** Matches the TURN credential lifetime: a session can't outlive its relay. */
const SESSION_TTL_S = 6 * 3600;
const RELEASE = `if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end`;

export function createBoardMedia(sfu: Sfu, redis: Redis): BoardMedia {
  const ownerKey = (s: string) => `media:session:${s}`;
  return {
    sfu,
    async register(sessionId, owner) {
      await redis.set(ownerKey(sessionId), JSON.stringify(owner), 'EX', SESSION_TTL_S);
    },
    async owner(sessionId) {
      const raw = await redis.get(ownerKey(sessionId));
      return raw ? (JSON.parse(raw) as SessionOwner) : null;
    },
    async owners(sessionIds) {
      const raw = await redis.mget(sessionIds.map(ownerKey));
      const found = new Map<string, SessionOwner>();
      for (const [i, id] of sessionIds.entries()) {
        const o = raw[i];
        if (o) found.set(id, JSON.parse(o) as SessionOwner);
      }
      return found;
    },
    async withSession(sessionId, fn) {
      const key = `media:sfu-lock:${sessionId}`;
      const token = randomUUID();
      const deadline = Date.now() + WAIT_MS;
      while ((await redis.set(key, token, 'PX', LOCK_MS, 'NX')) !== 'OK') {
        if (Date.now() > deadline)
          throw new SessionBusyError('This connection is busy. Try again.');
        await new Promise((r) => setTimeout(r, 40 + Math.random() * 60));
      }
      try {
        return await fn();
      } finally {
        await redis.eval(RELEASE, 1, key, token).catch(() => {});
      }
    },
  };
}

/** Already closed, or the session expired: the outcome we wanted anyway. */
export const isGone = (err: unknown) =>
  err instanceof SfuError &&
  (['close_track_error', 'not_found_track_error', 'not_found'].includes(err.code) ||
    err.status === 404 ||
    err.status === 410);
