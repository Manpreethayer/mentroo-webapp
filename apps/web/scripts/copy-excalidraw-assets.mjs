// Serve Excalidraw's fonts from our own origin instead of esm.sh (CSP, privacy, offline-ish).
// Runs before dev and build; the copy in public/fonts is not committed.
import { cpSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
// The package doesn't export package.json; its main file sits in dist/prod next to fonts/.
const from = join(dirname(require.resolve('@excalidraw/excalidraw')), 'fonts');
const to = join(import.meta.dirname, '..', 'public', 'fonts');
if (!existsSync(from)) throw new Error(`Excalidraw fonts not found at ${from}`);
cpSync(from, to, { recursive: true });
console.log('copied Excalidraw fonts to public/fonts');
