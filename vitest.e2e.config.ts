import { defineConfig } from 'vitest/config';

// Runs against the built programs, so `pnpm run build` comes first.
export default defineConfig({
  test: {
    include: ['apps/*/e2e/**/*.test.ts'],
    globalSetup: './scripts/require-database.ts',
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
