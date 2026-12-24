import { createHash } from 'node:crypto';
import { and, type Db, eq, gte, pageMetrics, publicPages, sql } from '@mentroo/db';
import type { PageActivity, PageDestination, PageInsights, PublicPage } from '@mentroo/shared';
import { z } from 'zod';

const dayMs = 86_400_000;
const date = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const firstDay = (now: number) => date(now - 29 * dayMs);

export const PageEvent = z.strictObject({
  version: z.int().positive().max(2147483647),
  target: z
    .string()
    .max(48)
    .regex(/^(view|(link|work):[a-f0-9-]{36}|(social|bio):\d{1,6})$/i),
});

type Links = Pick<PublicPage, 'links' | 'socials' | 'bioMarks' | 'bio'>;
type Work = Pick<PublicPage['work'][number], 'id' | 'kind' | 'title'>;
type Destination = Pick<PageDestination, 'title' | 'type'> & { key: string };

// The browser only sends a position or an ID from the current publication.
// Keep counts stable across reordering without retaining URLs or labels.
function linkTargets(page: Links) {
  const targets = new Map<string, Destination>();
  const digest = (value: string) => createHash('sha256').update(value).digest('base64url');
  for (const link of page.links) {
    if (!link.hidden)
      targets.set(`link:${link.id}`, { key: link.id, title: link.title, type: 'link' });
  }
  page.socials.forEach(({ network, url }, i) => {
    targets.set(`social:${i}`, {
      key: `social:${digest(JSON.stringify([network, url]))}`,
      title: network,
      type: 'social',
    });
  });
  const marks = page.bioMarks ?? [];
  for (let i = 0; i < marks.length; i++) {
    const mark = marks[i];
    if (!mark?.href) continue;
    // Match the public renderer when bold or italic splits one anchor into multiple runs.
    let end = mark.to;
    while (marks[i + 1]?.from === end && marks[i + 1]?.href === mark.href) {
      i++;
      end = marks[i]?.to ?? end;
    }
    const label = page.bio.slice(mark.from, end).trim();
    targets.set(`bio:${mark.from}`, {
      key: `bio:${digest(mark.href)}`,
      title: label || new URL(mark.href).hostname,
      type: 'bio',
    });
  }
  return targets;
}

export async function recordActivity(
  db: Db,
  handle: string,
  { version, target }: z.infer<typeof PageEvent>,
  page: { owner: string; data: Links } | undefined,
  work: Work[],
) {
  let kind: 'views' | 'clicks' | 'opens' = 'views';
  let key = '';
  let owner: string | undefined;
  if (target !== 'view') {
    if (!page) return;
    owner = page.owner;
    if (target.startsWith('work:')) {
      const item = work.find((w) => target === `work:${w.id}`);
      if (!item) return;
      kind = 'opens';
      key = item.id;
    } else {
      const link = linkTargets(page.data).get(target);
      if (!link) return;
      kind = 'clicks';
      key = link.key;
    }
  }

  // Views take one indexed statement, without fetching the profile or image.
  // Recheck visibility and revision at write time even for resolved clicks.
  await db.execute(sql`
    insert into ${pageMetrics} (owner_id, day, kind, target)
    select ${publicPages.ownerId}, ${date(Date.now())}::date, ${kind}, ${key}
    from ${publicPages}
    where ${and(
      eq(publicPages.handle, handle),
      eq(publicPages.visible, true),
      eq(publicPages.revision, version),
      owner ? eq(publicPages.ownerId, owner) : undefined,
    )}
    on conflict (owner_id, day, kind, target)
    do update set count = ${pageMetrics.count} + 1
  `);
}

export async function readInsights(
  db: Db,
  owner: string,
  page: Links | undefined,
  work: Work[],
  now = Date.now(),
): Promise<PageInsights> {
  const days: PageActivity[] = Array.from({ length: 30 }, (_, i) => ({
    day: date(now - (29 - i) * dayMs),
    views: 0,
    clicks: 0,
    opens: 0,
  }));
  const byDay = new Map(days.map((row) => [row.day, row]));
  const destinations = new Map<string, PageDestination>();
  const add = (key: string, title: string, type: PageDestination['type']) => {
    const item = { key, title, type, week: 0, month: 0 };
    destinations.set(key, item);
    return item;
  };
  if (page) {
    for (const { key, title, type } of linkTargets(page).values())
      add(`clicks:${key}`, title, type);
    for (const item of work) add(`opens:${item.id}`, item.title, item.kind);
  }
  const rows = await db
    .select()
    .from(pageMetrics)
    .where(and(eq(pageMetrics.ownerId, owner), gte(pageMetrics.day, firstDay(now))));
  const week = date(now - 6 * dayMs);
  for (const { day, kind, target, count } of rows) {
    const daily = byDay.get(day);
    if (!daily) continue;
    daily[kind] += count;
    if (kind === 'views') continue;
    const past = kind === 'opens' ? 'pastWork' : 'pastLinks';
    const item =
      destinations.get(`${kind}:${target}`) ??
      destinations.get(past) ??
      add(past, kind === 'opens' ? 'Previously featured work' : 'Previously published links', past);
    item.month += count;
    if (day >= week) item.week += count;
  }
  return { days, destinations: [...destinations.values()] };
}

// Keep the minute cleanup job bounded even after downtime.
export async function expireInsights(db: Db, now = Date.now()) {
  const deleted = await db.execute(sql`delete from ${pageMetrics} where ctid in (
    select ctid from ${pageMetrics} where day < ${firstDay(now)}::date order by day limit 2000
  )`);
  return deleted.count;
}
