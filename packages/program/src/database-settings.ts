import { check, integerText, z } from '@web-app/validation';

const databasePool = integerText({ min: 1, max: 1000, fallback: 10 });
const databaseTimeout = integerText({ min: 1, max: 3600, fallback: 15 });

const databaseUrl = z.string().regex(/^postgres(ql)?:\/\//);

// The messages never repeat the value: it may hold a password.
export function readDatabaseUrl(env: NodeJS.ProcessEnv): string {
  const result = check(databaseUrl, env['DATABASE_URL']);
  if (!result.ok) throw new Error('DATABASE_URL must be a postgres:// URL');
  return result.value;
}

/** How much of the database one process may use, and for how long. */
export function readDatabaseLimits(env: NodeJS.ProcessEnv) {
  const pool = check(databasePool, env['DATABASE_POOL']);
  if (!pool.ok) throw new Error('DATABASE_POOL must be an integer from 1 to 1000');
  const seconds = check(databaseTimeout, env['DATABASE_TIMEOUT']);
  if (!seconds.ok) throw new Error('DATABASE_TIMEOUT must be an integer from 1 to 3600');
  return { pool: pool.value, statementSeconds: seconds.value };
}
