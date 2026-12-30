import { defineConfig } from 'vitest/config';

// Runs the compiled JavaScript with Node's own loader, so `pnpm run build` comes first.
// `tsc` compiles neither the repository's tools nor `apps/web/lib`: Node runs their TypeScript.
export default defineConfig({
  test: {
    include: [
      'apps/*/dist/**/*.test.js',
      'packages/*/dist/**/*.test.js',
      'apps/web/lib/**/*.test.ts',
      'scripts/**/*.test.ts',
    ],
    exclude: ['**/node_modules/**'],
    globalSetup: './scripts/require-database.ts',
    setupFiles: './packages/adapter-postgres/dist/testing/test-database.js',
    execArgv: ['--enable-source-maps', '--throw-deprecation'],
    experimental: { viteModuleRunner: false },
  },
});
