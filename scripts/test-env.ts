import { existsSync } from 'node:fs';

/** Gives the test runner `DATABASE_URL` from a file; a variable already set wins. */
export function loadTestEnv(file = 'packages/adapter-postgres/.env'): void {
  if (existsSync(file)) process.loadEnvFile(file);
}
