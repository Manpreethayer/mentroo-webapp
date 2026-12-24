/**
 * Load test against a deployed environment (QA), with the same workload as boards.ts: many boards,
 * several people drawing non-stop on each, through the real load balancer, API and collab
 * servers. It measures what the people see (connection time, stroke delivery, failures and
 * drops); read the servers' CPU, memory and the database from CloudWatch and Supabase while it
 * runs (docs/load-testing.md).
 *
 *   API_URL=https://api.qa.mentroo.com COLLAB_URL=wss://collab.qa.mentroo.com \
 *   SUPABASE_URL=https://<qa-ref>.supabase.co SUPABASE_ANON_KEY=… SUPABASE_SERVICE_ROLE_KEY=… \
 *   BOARDS=100 PEOPLE=4 SECONDS=120 pnpm --filter @mentroo/collab load:hosted
 *
 * Test accounts (load-<run>-<n>@example.com) are made with QA's service key, signed in with
 * admin-made links (works with Turnstile on), and deleted with everything they made at the end.
 * It refuses any host that doesn't look like dev, qa or this machine: never run it in production.
 *
 * Settings: BOARDS, PEOPLE, SECONDS as in boards.ts; USERS accounts shared across the boards
 * (default 20: each joins several boards, as one person can; keeps sign-ins under rate limits);
 * RECORD=1 records every board.
 */

import { randomUUID } from 'node:crypto';
import { AGREEMENT_VERSION } from '@mentroo/shared';
import { allSynced, type Client, connect, draw, pct, sleep } from './workload';

const env = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`Set ${k}`);
  return v.replace(/\/+$/, '');
};
const API = env('API_URL');
const COLLAB = env('COLLAB_URL');
const SUPABASE = env('SUPABASE_URL');
const ANON = env('SUPABASE_ANON_KEY');
const SERVICE = env('SUPABASE_SERVICE_ROLE_KEY');
const BOARDS = Number(process.env.BOARDS ?? 20);
const PEOPLE = Number(process.env.PEOPLE ?? 4);
const SECONDS = Number(process.env.SECONDS ?? 60);
const USERS = Math.max(PEOPLE, Number(process.env.USERS ?? 20));
const RECORD = process.env.RECORD === '1';

// Never production: only dev, qa or this machine, unless a host is named on purpose.
const host = new URL(API).hostname;
const safe =
  /(^|\.)(dev|qa)\./.test(host) ||
  ['localhost', '127.0.0.1'].includes(host) ||
  process.env.LOAD_ALLOW_HOST === host;
if (!safe) throw new Error(`Refusing to load-test ${host}: only dev, qa or localhost.`);

const admin = { apikey: SERVICE, authorization: `Bearer ${SERVICE}` };
async function json<T>(res: Response, what: string): Promise<T> {
  if (!res.ok) throw new Error(`${what}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

/** A test account and its access token. */
async function account(email: string) {
  const user = await json<{ id: string }>(
    await fetch(`${SUPABASE}/auth/v1/admin/users`, {
      method: 'POST',
      headers: { ...admin, 'content-type': 'application/json' },
      body: JSON.stringify({ email, email_confirm: true }),
    }),
    'create account',
  );
  const link = await json<{ hashed_token?: string; properties?: { hashed_token?: string } }>(
    await fetch(`${SUPABASE}/auth/v1/admin/generate_link`, {
      method: 'POST',
      headers: { ...admin, 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'magiclink', email }),
    }),
    'sign-in link',
  );
  const session = await json<{ access_token: string }>(
    await fetch(`${SUPABASE}/auth/v1/verify`, {
      method: 'POST',
      headers: { apikey: ANON, 'content-type': 'application/json' },
      body: JSON.stringify({
        type: 'magiclink',
        token_hash: link.hashed_token ?? link.properties?.hashed_token,
      }),
    }),
    'sign in',
  );
  await call(session.access_token, 'POST', '/me/agreement', {
    version: AGREEMENT_VERSION,
    adult: true,
    acceptTerms: true,
    readPrivacy: true,
  });
  return { id: user.id, email, token: session.access_token };
}

const call = async <T>(token: string, method: string, path: string, body?: unknown) =>
  json<T>(
    await fetch(`${API}/v1${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body !== undefined && { 'content-type': 'application/json' }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    }),
    `${method} ${path}`,
  );

async function main() {
  const run = randomUUID().slice(0, 6);
  console.error(`run ${run}: ${USERS} accounts, ${BOARDS} boards × ${PEOPLE} people, ${SECONDS} s`);
  const users: Awaited<ReturnType<typeof account>>[] = [];
  const clients: Client[] = [];
  const failures: string[] = [];
  try {
    for (let i = 0; i < USERS; i++) users.push(await account(`load-${run}-${i}@example.com`));

    // Boards, each with PEOPLE different accounts: the owner makes it, the rest join by invite.
    const boards: { id: string; people: typeof users; session?: string }[] = [];
    for (let b = 0; b < BOARDS; b++) {
      const people = Array.from(
        { length: PEOPLE },
        (_, k) => users[(b + k) % USERS] as (typeof users)[number],
      );
      const owner = people[0] as (typeof users)[number];
      const board = await call<{ id: string }>(owner.token, 'POST', '/boards', {
        title: `Load ${run}`,
      });
      const view = await call<{ inviteUrl: string }>(
        owner.token,
        'PATCH',
        `/boards/${board.id}/settings`,
        { sharing: 'editor' },
      );
      const invite = view.inviteUrl.split('#i=')[1];
      for (const p of people.slice(1))
        await call(p.token, 'POST', `/boards/${board.id}/join`, { token: invite });
      boards.push({ id: board.id, people });
    }

    const latencies: number[] = [];
    const connectMs: number[] = [];
    let drops = 0;
    for (const b of boards)
      for (const p of b.people) {
        const c = connect({
          url: COLLAB,
          boardId: b.id,
          userId: p.id,
          token: p.token,
          latencies,
          connectMs,
          failures,
        });
        c.provider.on('disconnect', () => {
          drops++;
        });
        clients.push(c);
      }
    await allSynced(clients, 120);

    if (RECORD)
      for (const b of boards) {
        const s = await call<{ id: string }>(
          b.people[0]?.token ?? '',
          'POST',
          `/boards/${b.id}/sessions`,
        );
        b.session = s.id;
      }

    await sleep(1500);
    latencies.length = 0;
    const sent = await draw(clients, SECONDS);
    await sleep(3000);

    if (RECORD)
      for (const b of boards)
        if (b.session) await call(b.people[0]?.token ?? '', 'POST', `/sessions/${b.session}/end`);

    console.log(
      JSON.stringify(
        {
          target: { api: API, collab: COLLAB },
          workload: {
            accounts: USERS,
            boards: BOARDS,
            peoplePerBoard: PEOPLE,
            connections: clients.length,
            recording: RECORD,
            seconds: SECONDS,
            strokeUpdatesSent: sent,
            updatesPerSecond: Math.round(sent / SECONDS),
          },
          connect: { p50ms: Math.round(pct(connectMs, 50)), p95ms: Math.round(pct(connectMs, 95)) },
          delivery: {
            samples: latencies.length,
            p50ms: Math.round(pct(latencies, 50)),
            p95ms: Math.round(pct(latencies, 95)),
            p99ms: Math.round(pct(latencies, 99)),
          },
          reliability: {
            connectionDrops: drops,
            failures: failures.length,
            examples: failures.slice(0, 5),
          },
          servers:
            'Read CPU, memory, database and Redis from CloudWatch and Supabase for this window.',
        },
        null,
        2,
      ),
    );
  } finally {
    // Everything this run made goes: deleting an account erases its boards and sign-in.
    for (const c of clients) c.provider.destroy();
    for (const u of users) await call(u.token, 'DELETE', '/me').catch(() => undefined);
    console.error(`run ${run}: cleaned up ${users.length} test accounts`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
