import assert from 'node:assert/strict';
import test from 'node:test';
import { releaseMode, verifyBuild } from './check-release.mjs';

const env = {
  GITHUB_REPOSITORY: 'owner/mentroo-webapp',
  GITHUB_REF: 'refs/heads/main',
  GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_API_URL: 'https://api.github.test',
  SHA: 'a'.repeat(40),
  DEPLOY_ENVIRONMENTS: '["prod"]',
};
const build = {
  head_repository: { full_name: env.GITHUB_REPOSITORY },
  head_branch: 'main',
  head_sha: env.SHA,
  status: 'completed',
  conclusion: 'success',
  event: 'push',
};

test('direct release requires exactly one production environment', () => {
  assert.equal(releaseMode('[ "prod" ]'), 'direct');
  assert.equal(releaseMode('["dev","qa"]'), 'staged');
  assert.equal(releaseMode('["dev","qa","prod"]'), 'staged');
  for (const value of ['', '[]', 'bad', '"prod"', '["dev"]', '["qa","prod"]', '["prod","dev"]'])
    assert.throws(() => releaseMode(value));
});

test('only a successful main build of the requested revision qualifies', async () => {
  for (const event of ['push', 'workflow_dispatch']) {
    const result = await verifyBuild(env, async (url) => {
      assert.equal(url.pathname, '/repos/owner/mentroo-webapp/actions/workflows/deploy.yml/runs');
      assert.equal(url.searchParams.get('head_sha'), env.SHA);
      assert.equal(url.searchParams.get('branch'), 'main');
      return Response.json({ workflow_runs: [{ ...build, event }] });
    });
    assert.equal(result, 'direct');
  }
});

test('rejects wrong ref, automatic release or malformed revision before any API call', async () => {
  for (const patch of [
    { GITHUB_REF: 'refs/heads/other' },
    { GITHUB_EVENT_NAME: 'push' },
    { SHA: 'abcd' },
  ])
    await assert.rejects(
      verifyBuild({ ...env, ...patch }, () => assert.fail()),
      /main|SHA/,
    );
});

test('fails closed on missing, failed, stale, fork or PR runs and API failures', async () => {
  for (const patch of [
    { head_repository: { full_name: 'fork/mentroo-webapp' } },
    { head_sha: 'b'.repeat(40) },
    { head_branch: 'other' },
    { event: 'pull_request' },
    { status: 'in_progress' },
    { conclusion: 'failure' },
    { conclusion: 'cancelled' },
  ]) {
    const request = async () => Response.json({ workflow_runs: [{ ...build, ...patch }, build] });
    await assert.rejects(verifyBuild(env, request), /successful Deploy/);
  }
  await assert.rejects(verifyBuild(env, async () => Response.json({ workflow_runs: [] })));
  await assert.rejects(
    verifyBuild(env, async () => new Response(null, { status: 403 })),
    /403/,
  );
});
