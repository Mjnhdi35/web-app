import { defineConfig } from 'vitest/config';
import { loadTestEnv } from './scripts/test-env.ts';

loadTestEnv();

// Runs the compiled JavaScript with Node's own loader, so `pnpm run build` comes first.
// The repository's tools are never compiled: Node runs their TypeScript, as CI and hooks do.
export default defineConfig({
  test: {
    include: ['apps/*/dist/**/*.test.js', 'packages/*/dist/**/*.test.js', 'scripts/**/*.test.ts'],
    exclude: ['**/node_modules/**'],
    globalSetup: './scripts/require-database.ts',
    setupFiles: './packages/adapter-postgres/dist/testing/test-database.js',
    execArgv: ['--enable-source-maps', '--throw-deprecation'],
    experimental: { viteModuleRunner: false },
  },
});
