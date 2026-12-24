import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { FEATURES } from '@mentroo/shared/constants';

export const dynamic = 'force-static';

/**
 * The page HTML includes the entry scripts, but the browser-only canvas is a dynamic
 * import. Its chunks differ between /dashboard and /local/board. Index the latter's
 * references at build time to include the chunks specific to that entry point.
 * If the bundler changes format, prefer the full manifest over an incomplete board.
 */
export async function GET() {
  const root = join(process.cwd(), '.next', 'static');
  const all = new Set<string>();
  const board = new Set<string>();
  const helpers = new Map<string, string[]>();
  const small = new Set<string>();
  async function walk(dir: string) {
    for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(path);
        continue;
      }
      if (entry.name.endsWith('.map')) continue;
      const url = `/_next/static/${relative(root, path).split('\\').join('/')}`;
      all.add(url);
      if (FEATURES.books || !entry.name.endsWith('.js')) continue;
      const source = await readFile(path, 'utf8');
      const refs = Array.from(
        source.matchAll(/["'](static\/chunks\/[\w.-]+\.(?:js|css))["']/g),
        (ref) => `/_next/${ref[1]}`,
      );
      // The editor dynamically picks small helpers for file dialogs and canvas
      // polyfills. Include these even when this browser hasn't needed one online.
      // Bound the second level to avoid pulling in large optional modules.
      if (Buffer.byteLength(source) <= 8 * 1024) small.add(url);
      if (refs.length) helpers.set(url, refs);
      if (source.includes('.LocalBoard')) for (const ref of refs) board.add(ref);
    }
  }
  await walk(root);
  for (const chunk of board) {
    for (const ref of helpers.get(chunk) ?? []) if (small.has(ref)) board.add(ref);
  }
  const assets = [...board];
  const complete =
    assets.some((f) => f.endsWith('.css')) &&
    assets.some((f) => f.endsWith('.js')) &&
    assets.every((f) => all.has(f));
  return Response.json(complete ? assets : [...all]);
}
