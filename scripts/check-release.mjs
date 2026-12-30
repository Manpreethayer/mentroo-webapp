import { pathToFileURL } from 'node:url';

// Only an explicit single production environment can skip the hosted QA checks.
// Keep the original ["dev","qa"] configuration for existing staged releases.
export function releaseMode(environments) {
  const config = JSON.stringify(JSON.parse(environments || '[]'));
  if (config === '["prod"]') return 'direct';
  if (config === '["dev","qa"]' || config === '["dev","qa","prod"]') return 'staged';
  throw new Error('Production releases are disabled for this DEPLOY_ENVIRONMENTS setting.');
}

export async function verifyBuild(env, request = fetch) {
  if (env.GITHUB_REF !== 'refs/heads/main' || env.GITHUB_EVENT_NAME !== 'workflow_dispatch')
    throw new Error('Run the production release manually from main.');
  const mode = releaseMode(env.DEPLOY_ENVIRONMENTS);
  const sha = env.SHA;
  if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error('Expected a full commit SHA.');

  // Check the latest run for this revision, including failed or incomplete rebuilds.
  // A previous successful main build can be selected for a rollback.
  const url = new URL(
    `${env.GITHUB_API_URL}/repos/${env.GITHUB_REPOSITORY}/actions/workflows/deploy.yml/runs`,
  );
  url.search = new URLSearchParams({ branch: 'main', head_sha: sha, per_page: '1' }).toString();
  const response = await request(url, {
    headers: { authorization: `Bearer ${env.GH_TOKEN}`, accept: 'application/vnd.github+json' },
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok)
    throw new Error(`Could not verify the Deploy workflow (HTTP ${response.status}).`);
  const run = (await response.json()).workflow_runs?.[0];
  if (
    run?.head_sha !== sha ||
    run.head_branch !== 'main' ||
    run.head_repository?.full_name !== env.GITHUB_REPOSITORY ||
    !['push', 'workflow_dispatch'].includes(run.event) ||
    run.status !== 'completed' ||
    run.conclusion !== 'success'
  )
    throw new Error('This SHA needs a successful Deploy run on main, including both images.');
  return mode;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const mode = await verifyBuild(process.env);
  console.log(`mode=${mode}`);
}
