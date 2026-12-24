import {
  and,
  asc,
  boards,
  type Db,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  sessions,
  sql,
} from '@mentroo/db';
import {
  LIMITS,
  LIVE,
  PEOPLE_CHANNEL,
  type PeopleSignal,
  SESSION_CHANNEL,
  type SessionSignal,
} from '@mentroo/shared';
import type { Redis } from 'ioredis';
import type { Config } from './config';
import { cleanPageImages } from './page-images';
import { expireInsights } from './page-insights';
import type { Storage } from './storage';

interface Deps {
  db: Db;
  redis: Redis;
  storage: Storage;
  config: Pick<Config, 'S3_BUCKET_FILES' | 'S3_BUCKET_RECORDINGS' | 'S3_BUCKET_DOCUMENTS'>;
}

async function announceEnded(redis: Redis, ended: { id: string; boardId: string }[]) {
  for (const s of ended)
    await redis.publish(
      SESSION_CHANNEL,
      JSON.stringify({
        boardId: s.boardId,
        event: { type: 'session.ended', sessionId: s.id },
      } satisfies SessionSignal),
    );
}

/** Shut boards that were just deleted: end their sessions and show everyone out. */
export async function closeBoards({ db, redis }: Pick<Deps, 'db' | 'redis'>, boardIds: string[]) {
  if (!boardIds.length) return;
  const ended = await db
    .update(sessions)
    .set({ endedAt: new Date() })
    .where(and(inArray(sessions.boardId, boardIds), isNull(sessions.endedAt)))
    .returning({ id: sessions.id, boardId: sessions.boardId });
  await announceEnded(redis, ended);
  for (const boardId of boardIds)
    await redis.publish(
      PEOPLE_CHANNEL,
      JSON.stringify({ boardId, action: 'deleted' } satisfies PeopleSignal),
    );
}

/** Erase a board for good: its files and recordings (books belong to their owners), then every row about it. */
export async function eraseBoard(
  { db, storage, config }: Pick<Deps, 'db' | 'storage' | 'config'>,
  boardId: string,
) {
  await storage.deletePrefix(config.S3_BUCKET_FILES, `boards/${boardId}/`);
  await storage.deletePrefix(config.S3_BUCKET_RECORDINGS, `boards/${boardId}/`);
  await db.delete(boards).where(eq(boards.id, boardId));
}

/** End guests' sessions that ran past their limit. */
export async function endOverdueSessions({ db, redis }: Deps) {
  const ended = await db
    .update(sessions)
    .set({ endedAt: sql`now()` })
    .where(
      and(isNull(sessions.endedAt), isNotNull(sessions.endsAt), lt(sessions.endsAt, new Date())),
    )
    .returning({ id: sessions.id, boardId: sessions.boardId });
  await announceEnded(redis, ended);
  return ended.length;
}

/**
 * End sessions nobody has been on for a while (the host closed their laptop without ending it).
 * The collab servers keep a mark in Redis for each session with someone there.
 */
export async function endAbandonedSessions({ db, redis }: Deps, now = Date.now()) {
  const idleMs = LIVE.idleSeconds * 1000;
  const since = Number(await redis.get(LIVE.sinceKey));
  // No marks yet, or Redis was emptied recently: every board would look abandoned.
  if (!since || now - since < idleMs) return 0;
  let after = '00000000-0000-0000-0000-000000000000';
  let total = 0;
  for (;;) {
    const running = await db
      .select({ id: sessions.id })
      .from(sessions)
      .where(
        and(
          isNull(sessions.endedAt),
          lt(sessions.startedAt, new Date(now - idleMs)),
          gt(sessions.id, after),
        ),
      )
      .orderBy(asc(sessions.id))
      .limit(500);
    if (!running.length) return total;
    after = running[running.length - 1]?.id as string;
    const marks = await redis.mget(running.map((s) => LIVE.key(s.id)));
    const gone = running.filter((_, i) => marks[i] === null).map((s) => s.id);
    if (!gone.length) continue;
    const ended = await db
      .update(sessions)
      // When people left, not when we noticed, so the replay doesn't end in silence.
      .set({
        endedAt: sql`greatest(${sessions.startedAt}, ${new Date(now - idleMs).toISOString()}::timestamptz)`,
      })
      .where(and(inArray(sessions.id, gone), isNull(sessions.endedAt)))
      .returning({ id: sessions.id, boardId: sessions.boardId });
    await announceEnded(redis, ended);
    total += ended.length;
  }
}

/** Erase guests' boards that expired, and deleted boards past the time they can be restored. */
export async function eraseOldBoards(deps: Deps, now = Date.now()) {
  const cutoff = new Date(now - LIMITS.deletedBoardDays * 24 * 60 * 60 * 1000);
  const old = await deps.db
    .select({ id: boards.id })
    .from(boards)
    .where(
      or(
        and(isNotNull(boards.expiresAt), lt(boards.expiresAt, new Date(now))),
        and(isNotNull(boards.archivedAt), lt(boards.archivedAt, cutoff)),
      ),
    )
    // A different 50 each time, so boards that can't be erased right now don't hold up the rest.
    .orderBy(sql`random()`)
    .limit(50);
  const results = await Promise.allSettled(old.map((b) => eraseBoard(deps, b.id)));
  const failed = results.find((r) => r.status === 'rejected');
  if (failed && results.every((r) => r.status === 'rejected')) throw failed.reason;
  return results.filter((r) => r.status === 'fulfilled').length;
}

/** Once a minute, on whichever server gets there first. Every step is safe to repeat. */
export async function cleanUp(deps: Deps) {
  if ((await deps.redis.set('mentroo:cleanup', 1, 'EX', 50, 'NX')) !== 'OK') return null;
  return {
    overdue: await endOverdueSessions(deps),
    abandoned: await endAbandonedSessions(deps),
    erased: await eraseOldBoards(deps),
    thumbnails: await cleanPageImages(deps),
    insights: await expireInsights(deps.db),
  };
}
