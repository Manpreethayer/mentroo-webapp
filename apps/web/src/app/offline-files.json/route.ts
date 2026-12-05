import { readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';

// Made once, when the app is built.
export const dynamic = 'force-static';

/**
 * Every file of the app's built code, for the offline warm-up (components/local/offline.ts):
 * the service worker keeps them all, so any page that works offline opens offline, whichever
 * page was visited first. (The build splits code differently per page, so warming one page's
 * imports doesn't cover another's.)
 */
export async function GET() {
  const root = join(process.cwd(), '.next', 'static');
  const files: string[] = [];
  async function walk(dir: string) {
    for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) await walk(path);
      else if (!entry.name.endsWith('.map'))
        files.push(`/_next/static/${relative(root, path).split('\\').join('/')}`);
    }
  }
  await walk(root);
  return Response.json(files);
}
