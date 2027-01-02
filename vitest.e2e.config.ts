import { defineConfig } from 'vitest/config';

const benchmark = 'apps/api/e2e/benchmark.test.ts';

// Runs against the built programs, so `pnpm run build` comes first.
export default defineConfig({
  test: {
    globalSetup: './scripts/require-database.ts',
    testTimeout: 30_000,
    hookTimeout: 30_000,
    projects: [
      {
        extends: true,
        test: {
          name: 'programs',
          include: ['apps/*/e2e/**/*.test.ts'],
          exclude: [benchmark],
          sequence: { groupOrder: 0 },
        },
      },
      {
        extends: true,
        // It measures time, so it starts when nothing else is running any more.
        test: { name: 'benchmark', include: [benchmark], sequence: { groupOrder: 1 } },
      },
    ],
  },
});
