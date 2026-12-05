import { defineConfig } from 'vitest/config';

/** Tests run against the workspace packages' source, so nothing needs building first. */
const conditions = ['@mentroo/source', 'node'];

export default defineConfig({
  ssr: { resolve: { conditions } },
  test: { testTimeout: 20_000, hookTimeout: 60_000 },
});
