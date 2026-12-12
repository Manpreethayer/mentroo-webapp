#!/usr/bin/env node
/**
 * Checks that Supabase's browser-facing Data API exposes none of Mentroo's tables, using only the
 * public (anon) key, exactly as anyone on the internet could. Run it against any environment after
 * its migrations (the deploy does), or by hand:
 *
 *   SUPABASE_URL=https://<ref>.supabase.co SUPABASE_ANON_KEY=<public key> node scripts/check-data-api.mjs
 *
 * It reads every table name the migrations have ever created, then:
 *  1. asks the REST API for a row of each (anything but a refusal fails),
 *  2. reads the REST API's own table list (it must list none),
 *  3. asks GraphQL which collections it serves (it must serve none of ours).
 * Exits 1 on any exposure. It never prints the key.
 */
import { readdir, readFile } from 'node:fs/promises';

const url = process.env.SUPABASE_URL?.replace(/\/+$/, '');
const key = process.env.SUPABASE_ANON_KEY;
if (!url || !key) {
  console.error('Set SUPABASE_URL and SUPABASE_ANON_KEY (the public key).');
  process.exit(2);
}
const headers = { apikey: key, authorization: `Bearer ${key}` };

const dir = new URL('../packages/db/migrations/', import.meta.url);
const tables = new Set(['__drizzle_migrations']);
for (const file of (await readdir(dir)).filter((f) => f.endsWith('.sql')))
  for (const m of (await readFile(new URL(file, dir), 'utf8')).matchAll(
    /CREATE TABLE (?:IF NOT EXISTS )?"(?:public"\.")?([a-z_]+)"/gi,
  ))
    tables.add(m[1]);

const problems = [];

for (const table of [...tables].sort()) {
  const res = await fetch(`${url}/rest/v1/${table}?select=*&limit=1`, { headers });
  // 401/403: refused. 404: no such table (dropped since). Anything 2xx is an exposure.
  if (res.ok) problems.push(`REST serves "${table}" (HTTP ${res.status})`);
  else if (res.status >= 500) problems.push(`REST errored on "${table}" (HTTP ${res.status})`);
}

const root = await fetch(`${url}/rest/v1/`, { headers });
if (root.ok) {
  const spec = await root.json().catch(() => ({}));
  const listed = Object.keys(spec.paths ?? {}).filter((p) => p !== '/');
  if (listed.length) problems.push(`REST lists: ${listed.join(', ')}`);
}

const gql = await fetch(`${url}/graphql/v1`, {
  method: 'POST',
  headers: { ...headers, 'content-type': 'application/json' },
  body: JSON.stringify({ query: '{ __schema { queryType { fields { name } } } }' }),
});
if (gql.ok) {
  const body = await gql.json().catch(() => ({}));
  const served = (body?.data?.__schema?.queryType?.fields ?? [])
    .map((f) => f.name)
    .filter((n) => n.endsWith('Collection'));
  if (served.length) problems.push(`GraphQL serves: ${served.join(', ')}`);
}

if (problems.length) {
  console.error(`The Data API exposes Mentroo data:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log(
  `Data API closed: ${tables.size} tables checked over REST, plus its table list and GraphQL.`,
);
