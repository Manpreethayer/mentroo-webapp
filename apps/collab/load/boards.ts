/**
 * Load test for live boards: many boards, several people drawing on each, against real collab
 * servers. It measures what limits Mentroo first: how long a stroke takes to reach the others,
 * the collab server's CPU and memory, and how much the database writes.
 *
 * It starts its own collab server(s) on a throwaway database (from the local Postgres) with its
 * own token secret, so it never touches your boards or settings. Needs `pnpm stack:up`.
 *
 *   pnpm --filter @mentroo/collab load
 *   BOARDS=100 PEOPLE=4 SECONDS=60 SERVERS=2 pnpm --filter @mentroo/collab load
 *
 * Settings (environment):
 *   BOARDS   boards drawn on at once             (default 20)
 *   PEOPLE   people drawing on each board        (default 4)
 *   SECONDS  how long everyone draws             (default 45)
 *   SERVERS  collab servers sharing the boards   (default 1; 2+ syncs through Redis)
 *   RECORD   "1" to record every board, as with Record on (writes session_updates too)
 *
 * The workload is deliberately heavy: everyone draws non-stop. A stroke grows every 100 ms (as
 * the app sends a stroke while it's drawn), lasts 1–3 s, then a short pause and the next one.
 */
import { type ChildProcess, execFile, spawn } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { promisify } from 'node:util';
import { agreements, boardMembers, boards, createDb, profiles, sessions, sql } from '@mentroo/db';
import { testDatabase } from '@mentroo/db/testing';
import { AGREEMENT_VERSION, SESSION_CHANNEL } from '@mentroo/shared';
import { Redis } from 'ioredis';
import { allSynced, connect, draw, pct, sleep } from './workload';

const BOARDS = Number(process.env.BOARDS ?? 20);
const PEOPLE = Number(process.env.PEOPLE ?? 4);
const SECONDS = Number(process.env.SECONDS ?? 45);
const SERVERS = Number(process.env.SERVERS ?? 1);
const RECORD = process.env.RECORD === '1';

const SECRET = 'a-jwt-secret-only-the-load-test-uses';
const SUPABASE_URL = 'http://auth.load-test';
const REDIS_URL = 'redis://127.0.0.1:6380/11';
const PORTS = Array.from({ length: SERVERS }, (_, i) => 4281 + i);

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
function tokenFor(id: string) {
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({
    sub: id,
    iss: `${SUPABASE_URL}/auth/v1`,
    aud: 'authenticated',
    exp: Math.floor(Date.now() / 1000) + 3600,
  })}`;
  return `${body}.${createHmac('sha256', SECRET).update(body).digest('base64url')}`;
}
const mb = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
const run = promisify(execFile);

async function main() {
  const pg = await testDatabase('load');
  if (!pg) throw new Error('Postgres is not running: start it with `pnpm stack:up`.');
  const { db, close } = createDb(pg.url, { max: 4 });
  const redis = new Redis(REDIS_URL);
  await redis.flushdb();

  // --- the boards and the people on them ----------------------------------------------------
  const plan = Array.from({ length: BOARDS }, () => ({
    boardId: randomUUID(),
    people: Array.from({ length: PEOPLE }, () => randomUUID()),
  }));
  await db
    .insert(profiles)
    .values(plan.flatMap((b) => b.people.map((id) => ({ id, displayName: 'Load' }))));
  await db
    .insert(agreements)
    .values(
      plan.flatMap((b) => b.people.map((userId) => ({ userId, version: AGREEMENT_VERSION }))),
    );
  await db.insert(boards).values(
    plan.map((b) => ({
      id: b.boardId,
      ownerId: b.people[0] as string,
      sharing: 'editor' as const,
      title: 'Load test',
    })),
  );
  await db.insert(boardMembers).values(
    plan.flatMap((b) =>
      b.people.map((userId, i) => ({
        boardId: b.boardId,
        userId,
        role: i === 0 ? ('owner' as const) : ('participant' as const),
      })),
    ),
  );

  // --- the collab servers -------------------------------------------------------------------
  const servers: ChildProcess[] = PORTS.map((port) =>
    spawn(process.execPath, ['--import', 'tsx', '--conditions=@mentroo/source', 'src/index.ts'], {
      env: {
        ...process.env,
        NEXT_PUBLIC_MENTROO_FEATURES: RECORD ? 'recordings' : '',
        NODE_ENV: 'production',
        COLLAB_PORT: String(port),
        COLLAB_REDIS_SYNC: SERVERS > 1 ? 'true' : 'false',
        DATABASE_URL: pg.url,
        REDIS_URL,
        SUPABASE_URL,
        SUPABASE_JWT_SECRET: SECRET,
      },
      stdio: ['ignore', 'ignore', 'inherit'],
    }),
  );
  for (const port of PORTS)
    for (let i = 0; ; i++) {
      const up = await fetch(`http://127.0.0.1:${port}/healthz`).then(
        (r) => r.ok,
        () => false,
      );
      if (up) break;
      if (i > 150) throw new Error(`collab on ${port} did not start`);
      await sleep(100);
    }

  // --- connect everyone ---------------------------------------------------------------------
  const latencies: number[] = [];
  const connectMs: number[] = [];
  const clients = plan.flatMap((b, bi) =>
    b.people.map((userId, pi) =>
      connect({
        url: `ws://127.0.0.1:${PORTS[(bi * PEOPLE + pi) % PORTS.length]}`,
        boardId: b.boardId,
        userId,
        token: tokenFor(userId),
        latencies,
        connectMs,
      }),
    ),
  );
  await allSynced(clients);

  if (RECORD)
    for (const b of plan) {
      const [s] = await db
        .insert(sessions)
        .values({ boardId: b.boardId, startedBy: b.people[0] as string })
        .returning();
      await redis.publish(
        SESSION_CHANNEL,
        JSON.stringify({
          boardId: b.boardId,
          event: {
            type: 'session.started',
            sessionId: s?.id,
            startedAt: new Date().toISOString(),
            endsAt: null,
          },
        }),
      );
    }

  // --- measure ------------------------------------------------------------------------------
  const stats = async () => {
    const rows = await db.execute<{ docs: string; log: string; wal: string }>(sql`
      select
        (select coalesce(n_tup_ins + n_tup_upd, 0) from pg_stat_user_tables where relname = 'board_docs')::text as docs,
        (select coalesce(n_tup_ins, 0) from pg_stat_user_tables where relname = 'session_updates')::text as log,
        (select wal_bytes from pg_stat_wal)::text as wal`);
    const t = rows[0];
    return { docs: Number(t?.docs ?? 0), log: Number(t?.log ?? 0), wal: Number(t?.wal ?? 0) };
  };
  const usage: { cpu: number; rss: number }[] = [];
  const sample = setInterval(async () => {
    const pids = servers.map((s) => s.pid).join(',');
    const { stdout } = await run('ps', ['-o', '%cpu=,rss=', '-p', pids]).catch(() => ({
      stdout: '',
    }));
    for (const line of stdout.trim().split('\n').filter(Boolean)) {
      const [cpu, rss] = line.trim().split(/\s+/).map(Number);
      usage.push({ cpu: cpu ?? 0, rss: (rss ?? 0) * 1024 });
    }
  }, 1000);
  // How late this process's own timers run: if the load generator is the bottleneck, the
  // latencies it reports are its own, not the server's.
  const lags: number[] = [];
  let expected = performance.now() + 50;
  const lagTimer = setInterval(() => {
    const now = performance.now();
    lags.push(Math.max(0, now - expected));
    expected = now + 50;
  }, 50);

  await sleep(1500);
  const before = await stats();
  latencies.length = 0;

  // --- everyone draws -----------------------------------------------------------------------
  const sent = await draw(clients, SECONDS);
  await sleep(12_000); // let the last saves (at most every 10 s) land
  const after = await stats();
  clearInterval(sample);
  clearInterval(lagTimer);

  const [size] = await db.execute<{ avg: string; max: string }>(sql`
    select avg(length(state))::bigint::text as avg, max(length(state))::text as max from board_docs`);

  // --- report -------------------------------------------------------------------------------
  const cpu = usage.map((u) => u.cpu);
  const rss = usage.map((u) => u.rss);
  const seconds = SECONDS + 12;
  const result = {
    workload: {
      boards: BOARDS,
      peoplePerBoard: PEOPLE,
      connections: clients.length,
      servers: SERVERS,
      recording: RECORD,
      seconds: SECONDS,
      strokeUpdatesSent: sent,
      updatesPerSecond: Math.round(sent / SECONDS),
    },
    connect: {
      p50ms: Math.round(pct(connectMs, 50)),
      p95ms: Math.round(pct(connectMs, 95)),
    },
    delivery: {
      samples: latencies.length,
      p50ms: Math.round(pct(latencies, 50)),
      p95ms: Math.round(pct(latencies, 95)),
      p99ms: Math.round(pct(latencies, 99)),
    },
    collab: {
      cpuPercentAvg: Math.round(cpu.reduce((a, b) => a + b, 0) / Math.max(1, cpu.length)),
      cpuPercentMax: Math.round(Math.max(0, ...cpu)),
      memoryMax: mb(Math.max(0, ...rss)),
    },
    database: {
      boardSavesPerSecond: Number(((after.docs - before.docs) / seconds).toFixed(1)),
      recordingRowsPerSecond: Number(((after.log - before.log) / seconds).toFixed(1)),
      walPerSecond: mb((after.wal - before.wal) / seconds),
      walTotal: mb(after.wal - before.wal),
      boardSizeAvg: mb(Number(size?.avg ?? 0)),
      boardSizeMax: mb(Number(size?.max ?? 0)),
    },
    loadGenerator: {
      eventLoopLagP95ms: Math.round(pct(lags, 95)),
      note:
        pct(lags, 95) > 50
          ? 'The load generator itself was busy: delivery times include its own delay.'
          : 'The load generator kept up; delivery times are the servers’.',
    },
  };
  console.log(JSON.stringify(result, null, 2));

  // --- clean up -----------------------------------------------------------------------------
  for (const c of clients) c.provider.destroy();
  const exits = servers.map((s) => once(s, 'exit'));
  for (const s of servers) s.kill('SIGTERM');
  await Promise.race([Promise.all(exits), sleep(15_000)]);
  redis.disconnect();
  await close();
  await pg.drop();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
