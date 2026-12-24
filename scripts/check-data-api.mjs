#!/usr/bin/env node
// Check with the public key, without downloading rows or logging credentials.
// An unverified endpoint must never pass the deploy gate as an empty result.
import { readdir, readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

async function tableNames() {
  const dir = new URL('../packages/db/migrations/', import.meta.url);
  const tables = new Set(['__drizzle_migrations']);
  for (const file of (await readdir(dir)).filter((f) => f.endsWith('.sql')))
    for (const m of (await readFile(new URL(file, dir), 'utf8')).matchAll(
      /CREATE TABLE (?:IF NOT EXISTS )?"(?:public"\.)?([a-z_]+)"/gi,
    ))
      tables.add(m[1]);
  return [...tables].sort();
}

export async function checkDataApi(url, key, request = fetch) {
  if (!url || !key) throw new Error('Set SUPABASE_URL and SUPABASE_ANON_KEY.');
  const headers = { apikey: key, authorization: `Bearer ${key}` };
  const query = async (path, options = {}) => {
    const response = await request(`${url.replace(/\/+$/, '')}${path}`, {
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      ...options,
    });
    const body = await response.json().catch(() => null);
    return { status: response.status, body };
  };

  // Check that the key works first. A blanket 401 could simply be a bad key.
  const root = await query('/rest/v1/');
  const paths = root.body?.paths;
  if (root.status !== 200 || !paths || typeof paths !== 'object' || Array.isArray(paths))
    throw new Error(
      `Cannot verify REST metadata (HTTP ${root.status}). Check the project and public key.`,
    );
  if (Object.keys(paths).some((p) => p !== '/')) throw new Error('REST lists public resources.');

  const tables = await tableNames();
  for (const table of tables) {
    const { status, body } = await query(`/rest/v1/${table}?select=*&limit=0`);
    if ((status === 401 || status === 403) && body?.code === '42501') continue;
    // PostgREST reports dropped or non-exposed tables as missing.
    if (status === 404 && body?.code === 'PGRST205') continue;
    throw new Error(`REST did not confirm access denied for "${table}" (HTTP ${status}).`);
  }

  const { status, body } = await query('/graphql/v1', {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({ query: '{ __schema { queryType { fields { name } } } }' }),
  });
  const fields = body?.data?.__schema?.queryType?.fields;
  const disabled =
    status === 200 &&
    !body?.data &&
    body?.errors?.length === 1 &&
    body.errors[0]?.message === 'pg_graphql extension is not enabled.';
  if (!disabled) {
    if (
      status !== 200 ||
      body?.errors?.length ||
      !Array.isArray(fields) ||
      fields.some((f) => typeof f?.name !== 'string')
    )
      throw new Error(`Cannot verify GraphQL metadata (HTTP ${status}).`);
    if (fields.some((f) => f.name.endsWith('Collection')))
      throw new Error('GraphQL serves collections.');
  }
  return `Data API closed: ${tables.length} REST table checks, empty REST listing, GraphQL ${disabled ? 'disabled' : 'checked'}.`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(await checkDataApi(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
