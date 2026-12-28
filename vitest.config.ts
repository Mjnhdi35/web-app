import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Tests run the source of workspace packages, not their build.
  ssr: { resolve: { conditions: ['source', 'node', 'module', 'development|production'] } },
  test: {
    include: ['apps/*/src/**/*.test.ts', 'packages/*/src/**/*.test.ts', 'scripts/**/*.test.ts'],
    globalSetup: './scripts/require-database.ts',
    setupFiles: './packages/adapter-postgres/src/testing/test-database.ts',
  },
});
