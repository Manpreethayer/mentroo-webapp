// Serve Excalidraw's fonts and PDF.js's worker and data from our own origin instead of a CDN
// (CSP, privacy, offline-ish). Runs before dev and build; the copies in public/ are not
// committed.
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const pub = join(import.meta.dirname, '..', 'public');

// The package doesn't export package.json; its main file sits in dist/prod next to fonts/.
const fonts = join(dirname(require.resolve('@excalidraw/excalidraw')), 'fonts');
if (!existsSync(fonts)) throw new Error(`Excalidraw fonts not found at ${fonts}`);
cpSync(fonts, join(pub, 'fonts'), { recursive: true });

// PDF.js: the worker that parses PDFs, and what it fetches as needed (character maps for
// CJK text, the standard 14 fonts, WebAssembly image decoders, colour profiles).
const pdfjs = join(dirname(require.resolve('pdfjs-dist/package.json')));
const to = join(pub, 'pdfjs');
mkdirSync(to, { recursive: true });
cpSync(join(pdfjs, 'build', 'pdf.worker.min.mjs'), join(to, 'pdf.worker.min.mjs'));
for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs'])
  cpSync(join(pdfjs, dir), join(to, dir), { recursive: true });

console.log('copied Excalidraw fonts to public/fonts and PDF.js to public/pdfjs');
