import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Load the git-ignored root .env (TEST_DATABASE_URL) without overriding variables already set.
try {
  process.loadEnvFile(fileURLToPath(new URL('../../.env', import.meta.url)));
} catch {
  // No .env: database tests are skipped locally (CI sets TEST_DATABASE_URL itself).
}

// Test against the TypeScript source of @goldsmith/shared, so tests do not need a shared build.
// The other entries are Vite's default server conditions without `module`: that condition points
// some packages (@aws-sdk/*) at bundler-only builds Node cannot load; Node itself ignores it.
const conditions = ['@goldsmith/source', 'node', 'development|production'];

export default defineConfig({
  resolve: { conditions },
  ssr: { resolve: { conditions } },
  // hookTimeout: the after hooks that drop temp databases wait for the checkpoint every DROP DATABASE
  // forces, which flushes the whole shared server's dirty buffers (every file and every lane), so
  // under a full run one drop can take seconds and the default 10 s ran out (docs/setup/parallel-lanes.md).
  test: { environment: 'node', globalSetup: ['test/db/global-setup.ts'], hookTimeout: 60_000 },
});
