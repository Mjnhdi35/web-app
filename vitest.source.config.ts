import { defineConfig } from 'vitest/config';

// A quick run on the sources while writing code. Only `vitest.config.ts` counts as a check.
export default defineConfig({
  ssr: { resolve: { conditions: ['source', 'node', 'module', 'development|production'] } },
  test: {
    include: [
      'apps/*/src/**/*.test.ts',
      'apps/web/lib/**/*.test.ts',
      'packages/*/src/**/*.test.ts',
      'scripts/**/*.test.ts',
    ],
    globalSetup: './scripts/require-database.ts',
    setupFiles: './packages/adapter-postgres/src/testing/test-database.ts',
  },
});
