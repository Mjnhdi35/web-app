import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['apps/*/src/**/*.test.ts', 'scripts/**/*.test.ts'],
    globalSetup: './scripts/require-database.ts',
  },
});
