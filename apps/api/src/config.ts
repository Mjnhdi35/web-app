import * as z from '@web-app/zod';

export interface Config {
  port: number;
  adminToken: string;
}

const port = z
  .string()
  .regex(/^\d+$/)
  .default('3000')
  .transform(Number)
  .pipe(z.int().min(1).max(65535));

const sessionDays = z
  .string()
  .regex(/^\d+$/)
  .default('7')
  .transform(Number)
  .pipe(z.int().min(1).max(365));

// The characters an Authorization header can carry without quoting.
const adminToken = z.string().regex(/^[\x21-\x7e]{32,}$/);

const databaseUrl = z.string().regex(/^postgres(ql)?:\/\//);

// The messages never repeat the value: it may hold a password.
export function readConfig(env: NodeJS.ProcessEnv): Config {
  const result = port.safeParse(env['PORT']);
  if (!result.success) throw new Error('PORT must be an integer from 1 to 65535');
  const token = adminToken.safeParse(env['ADMIN_TOKEN']);
  if (!token.success) {
    throw new Error('ADMIN_TOKEN must be set to at least 32 characters without spaces');
  }
  return { port: result.data, adminToken: token.data };
}

export function readDatabaseUrl(env: NodeJS.ProcessEnv): string {
  const result = databaseUrl.safeParse(env['DATABASE_URL']);
  if (!result.success) throw new Error('DATABASE_URL must be a postgres:// URL');
  return result.data;
}

export function readSessionDays(env: NodeJS.ProcessEnv): number {
  const result = sessionDays.safeParse(env['SESSION_DAYS']);
  if (!result.success) throw new Error('SESSION_DAYS must be an integer from 1 to 365');
  return result.data;
}
