import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import {
  command,
  config,
  run,
  uploadFile,
  validateProject,
  verifyHistory,
  webEnv,
} from './demo.mjs';

const ref = 'abcdefghijklmnopqrst';
const settings = {
  VERCEL_TEAM: 'demo-team',
  VERCEL_PROJECT: 'mentroo-demo-team',
  WEB_URL: 'https://mentroo-demo-team.vercel.app',
  RAILWAY_PROJECT_ID: 'cc240912-04dc-41b9-b38d-c25766c3b691',
  API_URL: 'https://api-test.up.railway.app',
  COLLAB_URL: 'wss://collab-test.up.railway.app',
  SUPABASE_REF: ref,
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_1234567890abcdef',
  TURNSTILE_SITE_KEY: 'example-public-site-key',
  DATABASE_MIGRATION_URL: `postgresql://postgres.${ref}:fixture-only@aws-0-ap-south-1.pooler.supabase.com:5432/postgres`,
};
const parse = (more = {}) =>
  config(
    Object.entries({ ...settings, ...more })
      .map(([k, v]) => `${k}=${v}`)
      .join('\n'),
  );
const project = {
  name: settings.VERCEL_PROJECT,
  framework: 'nextjs',
  rootDirectory: 'apps/web',
  ssoProtection: { deploymentType: 'all' },
};

test('reject local, transaction, mismatched and ambiguous database targets', () => {
  assert.deepEqual({ ...parse() }, settings);
  for (const url of [
    'postgres://postgres@localhost:5432/postgres',
    settings.DATABASE_MIGRATION_URL.replace('5432', '6543'),
    settings.DATABASE_MIGRATION_URL.replace(ref, ref.split('').reverse().join('')),
    settings.DATABASE_MIGRATION_URL.replace('.com:', '.com.attacker.example:'),
    `${settings.DATABASE_MIGRATION_URL}?host=localhost`,
  ]) {
    assert.throws(() => parse({ DATABASE_MIGRATION_URL: url }), /session pooler/);
  }
});
test('reject production settings, secrets in public fields and unprotected projects', () => {
  for (const changed of [
    { WEB_URL: 'https://mentroo.com' },
    { VERCEL_PROJECT: 'mentroo-prod' },
    { SUPABASE_PUBLISHABLE_KEY: 'sb_secret_do-not-display' },
    { TURNSTILE_SITE_KEY: '1x00000000000000000000AA' },
    { API_URL: 'http://localhost:4100' },
    { DATABASE_URL: 'unexpected' },
  ])
    assert.throws(() => parse(changed));
  for (const changed of [
    { ssoProtection: null },
    { rootDirectory: '.' },
    { name: 'mentroo-prod' },
    { link: { type: 'github' } },
  ])
    assert.throws(() => validateProject({ ...project, ...changed }, settings));
  const env = webEnv(settings);
  assert.equal(env.NEXT_PUBLIC_MENTROO_FEATURES, '');
  assert.equal(env.NEXT_PUBLIC_APP_ENV, 'demo');
  assert.equal(env.NEXT_PUBLIC_STORAGE_ORIGIN, `https://${ref}.storage.supabase.co`);
  assert.doesNotMatch(
    command(settings, 'web', 'abc').join(' '),
    /fixture-only|DATABASE|INVITE_SECRET/,
  );
});
test('pending migrations are allowed only in migrate and divergent histories always stop', () => {
  const local = [{ hash: 'one', folderMillis: 123 }];
  verifyHistory([{ hash: 'one', created_at: '123' }], local, false);
  verifyHistory([], local, true);
  assert.throws(() => verifyHistory([], local, false));
  assert.throws(() => verifyHistory([{ hash: 'different', created_at: '123' }], local, true));
  assert.throws(() => verifyHistory([{ hash: 'one', created_at: '456' }], local, true));
});
test('local files and unrelated apps are excluded from upload folders', () => {
  for (const name of [
    '.env',
    '.env.demo',
    'apps/web/.env.local',
    'apps/web/.next/server/data',
    'apps/web/test/fixture.ts',
    'apps/web/private.pem',
    'apps/api/src/index.ts',
    'packages/db/src/schema.ts',
    'demo/example.env',
    '.github/workflows/deploy.yml',
    '.vercel/project.json',
  ])
    assert.equal(uploadFile(name, 'web'), false, name);
  assert.equal(uploadFile('apps/web/src/app/page.tsx', 'web'), true);
  assert.equal(uploadFile('packages/shared/src/constants.ts', 'web'), true);
});
test('dry runs never call the network, provider commands or migrations', async () => {
  const fail = () => assert.fail('unexpected side effect');
  for (const name of ['setup', 'migrate', 'deploy', 'web', 'api', 'collab'])
    await run(name, parse(), true, { execute: fail, db: fail, health: fail });
});
test('deploy uses a separate upload per service, checks versions and cleans up', async () => {
  const events = [];
  let directory;
  const execute = (folder, args) => {
    directory = folder;
    assert.doesNotMatch(args.join(' '), /fixture-only/);
    if (args[1] === 'api') return JSON.stringify(project);
    if (args[1] === 'whoami') return;
    assert(!readdirSync(folder, { recursive: true }).some((f) => f.includes('.env')));
    if (args[0] === 'railway') {
      const service = args.at(-1);
      assert.deepEqual(args.slice(1), [
        'up',
        '--project',
        settings.RAILWAY_PROJECT_ID,
        '--environment',
        'demo',
        '--service',
        service,
      ]);
      const docker = readFileSync(join(folder, 'Dockerfile'), 'utf8');
      assert.match(docker, new RegExp(`ARG APP=${service}`));
      assert.doesNotMatch(docker, /mount=type=cache/);
      assert(existsSync(join(folder, 'apps', service, 'src/index.ts')));
      events.push(service);
    } else {
      assert(existsSync(join(folder, 'apps/web/src/app/page.tsx')));
      assert(!existsSync(join(folder, 'apps/api')));
      assert(args.includes('NEXT_PUBLIC_APP_ENV=demo'));
      assert(args.includes(settings.VERCEL_PROJECT));
      events.push('web');
    }
  };
  await run('deploy', parse(), false, {
    execute,
    db: (_, apply) => {
      assert.equal(apply, false);
      events.push('db');
    },
    health: (url, version) => {
      assert.match(version, /^[0-9a-f]{40}$/);
      events.push(url);
    },
  });
  assert.deepEqual(events, [
    'db',
    'api',
    settings.API_URL,
    'collab',
    'https://collab-test.up.railway.app',
    'web',
  ]);
  assert(!existsSync(directory));
});
test('a failed API readiness check stops the rollout', async () => {
  let calls = 0;
  await assert.rejects(
    run('deploy', parse(), false, {
      db: () => {},
      execute: (_, args) => {
        if (args[1] === 'up') calls++;
        return JSON.stringify(project);
      },
      health: () => {
        throw new Error('wrong revision');
      },
    }),
    /wrong revision/,
  );
  assert.equal(calls, 1);
});
