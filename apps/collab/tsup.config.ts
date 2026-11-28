import { defineConfig } from 'tsup';

// One self-contained file per service; workspace packages are bundled in from source.
export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  target: 'node24',
  sourcemap: true,
  clean: true,
  noExternal: [/^@mentroo\//],
  esbuildOptions(o) {
    o.conditions = ['@mentroo/source'];
  },
});
