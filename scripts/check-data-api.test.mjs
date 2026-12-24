import assert from 'node:assert/strict';
import test from 'node:test';
import { checkDataApi } from './check-data-api.mjs';

const check = (overrides = {}) =>
  checkDataApi('https://example.test', 'fixture', async (url) => {
    const path = new URL(url).pathname;
    if (overrides[path]) return overrides[path];
    if (path === '/rest/v1/') return Response.json({ paths: { '/': {} } });
    if (path === '/graphql/v1')
      return Response.json({ data: { __schema: { queryType: { fields: [] } } } });
    return Response.json({ code: '42501' }, { status: 401 });
  });

test('accepts explicit refusals, retired tables and locally disabled GraphQL', async () => {
  assert.match(await check(), /GraphQL checked/);
  assert.match(
    await check({
      '/rest/v1/board_documents': Response.json({ code: 'PGRST205' }, { status: 404 }),
      '/graphql/v1': Response.json({
        errors: [{ message: 'pg_graphql extension is not enabled.' }],
      }),
    }),
    /GraphQL disabled/,
  );
});

test('stops rollout on exposure, bad keys, unexpected denials or inconclusive responses', async () => {
  for (const [path, response] of [
    ['/rest/v1/', new Response(null, { status: 401 })],
    ['/rest/v1/', Response.json({ paths: { '/page_metrics': {} } })],
    ['/rest/v1/page_metrics', Response.json([])],
    ['/rest/v1/page_metrics', new Response(null, { status: 403 })],
    ['/graphql/v1', new Response(null, { status: 503 })],
    ['/graphql/v1', Response.json({ errors: [{ message: 'invalid' }] })],
    [
      '/graphql/v1',
      Response.json({
        data: { __schema: { queryType: { fields: [{ name: 'boardsCollection' }] } } },
      }),
    ],
  ])
    await assert.rejects(check({ [path]: response }));
});
