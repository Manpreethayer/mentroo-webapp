// Manual demo deployments only. Never load the development env, link the checkout,
// or pass migration credentials to a provider CLI.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';
import { checkDataApi } from './check-data-api.mjs';

const root = resolve(import.meta.dirname, '..');
const fromDb = createRequire(join(root, 'packages/db/package.json'));
const migrationsFolder = join(root, 'packages/db/migrations');
const targets = {
  deploy: ['api', 'collab', 'web'],
  api: ['api'],
  collab: ['collab'],
  web: ['web'],
  setup: [],
  migrate: [],
};

function assert(ok, message) {
  if (!ok) throw new Error(message);
}

export function config(input) {
  const v = parseEnv(input);
  const keys = [
    'VERCEL_TEAM',
    'VERCEL_PROJECT',
    'WEB_URL',
    'RAILWAY_PROJECT_ID',
    'API_URL',
    'COLLAB_URL',
    'SUPABASE_REF',
    'SUPABASE_PUBLISHABLE_KEY',
    'TURNSTILE_SITE_KEY',
    'DATABASE_MIGRATION_URL',
  ];
  assert(
    Object.keys(v).every((k) => keys.includes(k)),
    'Unexpected setting in .env.demo. Use only the demo template keys.',
  );
  for (const key of keys) assert(v[key]?.trim(), `Set ${key} in .env.demo.`);
  assert(
    /^[a-z0-9][a-z0-9-]*$/.test(v.VERCEL_TEAM) && v.VERCEL_TEAM !== 'your-team-slug',
    'Use the Vercel team slug.',
  );
  assert(
    /^mentroo-demo(-[a-z0-9-]+)?$/.test(v.VERCEL_PROJECT) &&
      !v.VERCEL_PROJECT.endsWith('-yourname'),
    'Use a separate mentroo-demo project.',
  );
  assert(
    v.WEB_URL === `https://${v.VERCEL_PROJECT}.vercel.app` ||
      v.WEB_URL === 'https://demo.mentroo.com',
    'Use the stable demo project URL or https://demo.mentroo.com without a trailing slash.',
  );
  assert(
    /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v.RAILWAY_PROJECT_ID),
    'Expected a Railway project UUID.',
  );
  assert(
    /^https:\/\/[a-z0-9-]+\.up\.railway\.app$/.test(v.API_URL) &&
      !v.API_URL.includes('replace-api.'),
    'Use the Railway API HTTPS origin.',
  );
  assert(
    /^wss:\/\/[a-z0-9-]+\.up\.railway\.app$/.test(v.COLLAB_URL) &&
      !v.COLLAB_URL.includes('replace-collab.'),
    'Use the Railway collaboration WSS origin.',
  );
  assert(v.API_URL !== v.COLLAB_URL.replace('wss:', 'https:'), 'Use separate Railway domains.');
  assert(
    /^[a-z0-9]{20}$/.test(v.SUPABASE_REF),
    'Expected the 20-character Supabase demo project reference.',
  );
  assert(
    /^sb_publishable_[\w-]{16,}$/.test(v.SUPABASE_PUBLISHABLE_KEY),
    'Use a Supabase publishable key only.',
  );
  assert(
    /^[\w-]{15,100}$/.test(v.TURNSTILE_SITE_KEY) &&
      !/^[123]x0+[A-Z]{2}$/.test(v.TURNSTILE_SITE_KEY),
    'Use a real demo Turnstile site key.',
  );
  const db = URL.parse(v.DATABASE_MIGRATION_URL);
  assert(
    db &&
      ['postgres:', 'postgresql:'].includes(db.protocol) &&
      db.port === '5432' &&
      db.username === `postgres.${v.SUPABASE_REF}` &&
      db.password &&
      !/^(PASSWORD|\[YOUR-PASSWORD\]|%5BYOUR-PASSWORD%5D)$/i.test(db.password) &&
      /^[a-z0-9-]+\.pooler\.supabase\.com$/.test(db.hostname) &&
      db.pathname === '/postgres' &&
      !db.search &&
      !db.hash,
    'DATABASE_MIGRATION_URL must use the demo project session pooler on 5432 with an encoded password and no query string.',
  );
  return v;
}

export function webEnv(c) {
  const ref = c.SUPABASE_REF;
  return {
    MENTROO_DEPLOY_ENV: 'demo',
    NEXT_PUBLIC_APP_ENV: 'demo',
    NEXT_PUBLIC_APP_URL: c.WEB_URL,
    NEXT_PUBLIC_API_URL: c.API_URL,
    NEXT_PUBLIC_COLLAB_URL: c.COLLAB_URL,
    NEXT_PUBLIC_SUPABASE_URL: `https://${ref}.supabase.co`,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: c.SUPABASE_PUBLISHABLE_KEY,
    NEXT_PUBLIC_STORAGE_ORIGIN: `https://${ref}.storage.supabase.co`,
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: c.TURNSTILE_SITE_KEY,
    NEXT_PUBLIC_MENTROO_FEATURES: '',
  };
}

export function uploadFile(path, service) {
  if (
    /(^|\/)(\.|node_modules\/|dist\/|coverage\/|test\/|tests\/|load\/)|\.(pem|key|p12|log|env|tsbuildinfo)$/.test(
      path,
    )
  )
    return false;
  if (
    [
      'package.json',
      'pnpm-lock.yaml',
      'pnpm-workspace.yaml',
      'turbo.json',
      'vitest.shared.ts',
    ].includes(path)
  )
    return true;
  const [group, name, ...parts] = path.split('/');
  if (group === 'apps' && name === service) {
    if (service === 'web' && (parts[0] === 'public' || parts[0] === 'scripts')) return true;
  } else if (
    group !== 'packages' ||
    !['shared', 'tsconfig', ...(service === 'web' ? [] : ['auth', 'db'])].includes(name)
  )
    return false;
  return (
    parts[0] === 'src' ||
    /^(package\.json|tsconfig\.json|base\.json|[\w-]+\.config\.(ts|mjs))$/.test(parts.join('/'))
  );
}

// Include uncommitted and untracked source, exclude local env, Git metadata and provider links.
export function snapshot() {
  const files = execFileSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    { cwd: root, encoding: 'utf8' },
  )
    .split('\0')
    .filter(Boolean);
  const data = new Map();
  const hash = createHash('sha256');
  for (const path of files.sort()) {
    if (
      path !== 'docker/node-service.Dockerfile' &&
      !targets.deploy.some((s) => uploadFile(path, s))
    )
      continue;
    const src = join(root, path);
    const stat = lstatSync(src, { throwIfNoEntry: false });
    if (!stat) continue;
    assert(stat.isFile(), `Unexpected link or directory in upload: ${path}`);
    const bytes = readFileSync(src);
    data.set(path, bytes);
    hash.update(path).update('\0').update(bytes).update('\0');
  }
  return { data, version: hash.digest('hex').slice(0, 40) };
}

export function stage(folder, service, source) {
  assert(targets.deploy.includes(service), 'Unknown service.');
  for (const [path, bytes] of source.data) {
    if (!uploadFile(path, service)) continue;
    const dest = join(folder, path);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, bytes);
  }
  if (service === 'web') {
    writeFileSync(join(folder, '.vercelignore'), '**/.env*\n**/node_modules\n**/.next\n');
    return;
  }
  // Railway cache IDs are service-specific. Keep the original Dockerfile untouched.
  const template = source.data.get('docker/node-service.Dockerfile').toString();
  const dockerfile = template
    .replaceAll(/^ARG APP$/gm, `ARG APP=${service}`)
    .replace('ARG GIT_SHA=dev', `ARG GIT_SHA=${source.version}`)
    .replaceAll('--mount=type=cache,id=pnpm,target=/pnpm/store ', '');
  assert(
    !dockerfile.includes('--mount=type=cache') &&
      dockerfile.includes(`ARG APP=${service}`) &&
      dockerfile.includes(source.version),
    'Review the demo Dockerfile after changes to the service build.',
  );
  writeFileSync(join(folder, 'Dockerfile'), dockerfile);
}

export function command(c, service, version) {
  if (service !== 'web')
    return [
      'railway',
      'up',
      '--project',
      c.RAILWAY_PROJECT_ID,
      '--environment',
      'demo',
      '--service',
      service,
    ];
  const settings = { ...webEnv(c), NEXT_PUBLIC_RELEASE: version };
  const flags = Object.entries(settings).flatMap(([k, v]) => [
    '--build-env',
    `${k}=${v}`,
    '--env',
    `${k}=${v}`,
  ]);
  // Use the dedicated demo project's stable domain. The app environment stays "demo".
  return [
    'vercel',
    'deploy',
    '--yes',
    '--prod',
    '--scope',
    c.VERCEL_TEAM,
    '--project',
    c.VERCEL_PROJECT,
    ...flags,
  ];
}

export function validateProject(project, c) {
  assert(
    project.name === c.VERCEL_PROJECT &&
      project.sourceFilesOutsideRootDirectory !== false &&
      project.rootDirectory === 'apps/web' &&
      project.framework === 'nextjs',
    'Check the dedicated Vercel project, Next.js preset, apps/web root and access to workspace packages.',
  );
  assert(
    project.ssoProtection?.deploymentType === 'all',
    'Enable Vercel Authentication for All Deployments on the demo project.',
  );
  assert(!project.link, 'Use a standalone Vercel demo project without a Git integration.');
}

export function verifyHistory(rows, local, allowPending) {
  assert(
    rows.every(
      (row, i) => row.hash === local[i]?.hash && Number(row.created_at) === local[i]?.folderMillis,
    ),
    'Demo migration history differs from this checkout. Check the project and migration files.',
  );
  assert(
    allowPending || rows.length === local.length,
    'Pending demo migrations. Run pnpm demo:migrate first.',
  );
}

// Use the same Drizzle journal and table as packages/db/drizzle.config.ts.
// The connection is explicit. Neither DATABASE_URL nor a development fallback is used.
async function database(c, apply) {
  const postgres = fromDb('postgres');
  const { drizzle } = fromDb('drizzle-orm/postgres-js');
  const { migrate } = fromDb('drizzle-orm/postgres-js/migrator');
  const { readMigrationFiles } = fromDb('drizzle-orm/migrator');
  const local = readMigrationFiles({ migrationsFolder });
  const sql = postgres(c.DATABASE_MIGRATION_URL, {
    max: 1,
    ssl: { rejectUnauthorized: true },
    prepare: false,
    connect_timeout: 12,
    onnotice: () => {},
  });
  const history = async () => {
    const [row] = await sql`select to_regclass('public.__drizzle_migrations') as journal`;
    return row.journal
      ? sql`select hash, created_at from public.__drizzle_migrations order by id`
      : [];
  };
  try {
    const before = await history();
    verifyHistory(before, local, apply);
    if (apply && before.length < local.length) {
      console.log(`${local.length - before.length} pending migrations on ${c.SUPABASE_REF}.`);
      const terminal = createInterface({ input: process.stdin, output: process.stdout });
      try {
        const answer = await terminal.question(
          'Type the demo Supabase project reference to apply migrations: ',
        );
        assert(answer.trim() === c.SUPABASE_REF, 'Migration cancelled.');
      } finally {
        terminal.close();
      }
      await migrate(drizzle(sql), {
        migrationsFolder,
        migrationsSchema: 'public',
        migrationsTable: '__drizzle_migrations',
      });
      verifyHistory(await history(), local, false);
    }
    console.log(`Verified ${local.length} migrations.`);
  } catch (error) {
    if (/^(Demo migration history|Pending demo|Migration cancelled)/.test(error.message))
      throw error;
    const code = /^[A-Z0-9_]{3,40}$/.test(error.code)
      ? error.code
      : 'connection or migration error';
    throw new Error(
      `Demo database check failed (${code}). Check the session pooler, TLS and Supabase logs.`,
    );
  } finally {
    await sql.end({ timeout: 2 });
  }
  // Publishable keys go in apikey, not in a user's Authorization header.
  console.log(
    await checkDataApi(
      webEnv(c).NEXT_PUBLIC_SUPABASE_URL,
      c.SUPABASE_PUBLISHABLE_KEY,
      (url, init) => fetch(url, { ...init, headers: { apikey: init.headers.apikey } }),
    ),
  );
}

function cli(folder, [name, ...args], capture = false) {
  // Keep CLI account sessions but discard inherited project links, tokens and app settings.
  const env = Object.fromEntries(
    [
      'PATH',
      'HOME',
      'LANG',
      'USER',
      'TMPDIR',
      'TERM',
      'XDG_CONFIG_HOME',
      'XDG_DATA_HOME',
      'XDG_CACHE_HOME',
    ].flatMap((k) => (process.env[k] ? [[k, process.env[k]]] : [])),
  );
  try {
    return execFileSync(name, args, {
      cwd: folder,
      env,
      encoding: 'utf8',
      stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
    });
  } catch (error) {
    if (error.code === 'ENOENT')
      throw new Error(`Install ${name} first. See docs/demo-deployment.md.`);
    throw new Error(`${name} ${args[0]} failed. Check the CLI output and demo project settings.`);
  }
}

async function ready(origin, version) {
  for (let i = 0; i < 15; i++) {
    try {
      const response = await fetch(`${origin}/readyz`, {
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      });
      const status = await response.json();
      if (response.ok && status.ok === true && (!version || status.version === version)) return;
    } catch {
      // Retry while a new container starts.
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw new Error(
    `${origin}/readyz did not report the expected healthy deployment. Check Railway before continuing.`,
  );
}

export async function run(action, c, dry, { execute = cli, db = database, health = ready } = {}) {
  const services = targets[action];
  const source = snapshot();
  console.log(
    `Demo only · ${c.WEB_URL} · Supabase ${c.SUPABASE_REF} · Railway ${c.RAILWAY_PROJECT_ID}/demo`,
  );
  if (action === 'setup') {
    console.log('Local demo settings validated. No provider contacted.');
    console.log('Railway public settings for both services:');
    console.log(`APP_ENV=demo\nSUPABASE_URL=https://${c.SUPABASE_REF}.supabase.co`);
    console.log('Additional public settings for api:');
    console.log(
      `PORT=4100\nAPI_PORT=4100\nWEB_URL=${c.WEB_URL}\nS3_BUCKET_FILES=board-files\nS3_FORCE_PATH_STYLE=true\nS3_ENDPOINT=https://${c.SUPABASE_REF}.storage.supabase.co/storage/v1/s3`,
    );
    console.log('Additional public settings for collab:');
    console.log('PORT=4101\nCOLLAB_PORT=4101');
    console.log('Add server credentials in Railway as described in docs/demo-deployment.md.');
    return;
  }
  const dir = mkdtempSync(join(tmpdir(), 'mentroo-demo-'));
  try {
    for (const service of services) {
      const path = join(dir, service);
      mkdirSync(path);
      stage(path, service, source);
      console.log(`Prepared ${service} · ${source.version.slice(0, 10)}`);
    }
    if (dry) {
      console.log('Dry run complete. Skipped provider calls, migrations and uploads.');
      return;
    }
    if (services.includes('web')) {
      const response = execute(
        dir,
        ['vercel', 'api', `/v9/projects/${c.VERCEL_PROJECT}`, '--scope', c.VERCEL_TEAM, '--raw'],
        true,
      );
      validateProject(JSON.parse(response), c);
    }
    if (services.some((s) => s !== 'web')) execute(dir, ['railway', 'whoami']);
    await db(c, action === 'migrate');
    const origins = { api: c.API_URL, collab: c.COLLAB_URL.replace('wss:', 'https:') };
    if (action === 'web') {
      for (const url of Object.values(origins)) await health(url);
    }
    for (const service of services) {
      console.log(`Deploying demo ${service}...`);
      execute(join(dir, service), command(c, service, source.version));
      if (service !== 'web') await health(origins[service], source.version);
    }
    if (services.includes('web'))
      console.log(`Open ${c.WEB_URL} and complete the demo smoke checks.`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [action, ...args] = process.argv.slice(2);
    assert(
      Object.hasOwn(targets, action) && args.every((v) => v === '--dry-run'),
      'Use pnpm demo:setup, demo:migrate, demo:deploy, demo:web, demo:api or demo:collab with optional --dry-run.',
    );
    const file = join(root, '.env.demo');
    const stat = lstatSync(file, { throwIfNoEntry: false });
    assert(stat?.isFile(), 'Create .env.demo first. See docs/demo-deployment.md, step 5.');
    assert((stat.mode & 0o077) === 0, 'Protect the demo credentials with chmod 600 .env.demo.');
    await run(action, config(readFileSync(file, 'utf8')), args.includes('--dry-run'));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
