import * as z from 'zod';

export interface Config {
  port: number;
}

const port = z
  .string()
  .regex(/^\d+$/)
  .default('3000')
  .transform(Number)
  .pipe(z.int().min(1).max(65535));

const databaseUrl = z.string().regex(/^postgres(ql)?:\/\//);

// The messages never repeat the value: it may hold a password.
export function readConfig(env: NodeJS.ProcessEnv): Config {
  const result = port.safeParse(env['PORT']);
  if (!result.success) throw new Error('PORT must be an integer from 1 to 65535');
  return { port: result.data };
}

export function readDatabaseUrl(env: NodeJS.ProcessEnv): string {
  const result = databaseUrl.safeParse(env['DATABASE_URL']);
  if (!result.success) throw new Error('DATABASE_URL must be a postgres:// URL');
  return result.data;
}
