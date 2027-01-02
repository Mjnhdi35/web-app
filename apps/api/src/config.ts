import { isIP } from 'node:net';
import { check, integerText, z } from '@web-app/validation';

export interface Config {
  port: number;
  adminToken: string;
}

const port = integerText({ min: 1, max: 65535, fallback: 3000 });

const sessionDays = integerText({ min: 1, max: 365, fallback: 7 });
const drainSeconds = integerText({ min: 0, max: 60, fallback: 0 });

// The characters an Authorization header can carry without quoting.
const adminToken = z.string().regex(/^[\x21-\x7e]{32,}$/);

// Exact words only: a typo must not turn schema changes on or off unnoticed.
const flag = z.enum(['true', 'false']).optional();

// The messages never repeat the value: it may hold a password.
export function readConfig(env: NodeJS.ProcessEnv): Config {
  const result = check(port, env['PORT']);
  if (!result.ok) throw new Error('PORT must be an integer from 1 to 65535');
  const token = check(adminToken, env['ADMIN_TOKEN']);
  if (!token.ok) {
    throw new Error('ADMIN_TOKEN must be set to at least 32 characters without spaces');
  }
  return { port: result.value, adminToken: token.value };
}

/** How long a process that stops still answers, so that a proxy notices first. */
export function readDrainSeconds(env: NodeJS.ProcessEnv): number {
  const result = check(drainSeconds, env['DRAIN_SECONDS']);
  if (!result.ok) throw new Error('DRAIN_SECONDS must be an integer from 0 to 60');
  return result.value;
}

export function readSessionDays(env: NodeJS.ProcessEnv): number {
  const result = check(sessionDays, env['SESSION_DAYS']);
  if (!result.ok) throw new Error('SESSION_DAYS must be an integer from 1 to 365');
  return result.value;
}

const origin = z.url({ protocol: /^https?$/ });

/** A comma-separated list of origins, such as `http://localhost:3002`; none when unset. */
export function readCorsOrigins(env: NodeJS.ProcessEnv): string[] {
  const given = (env['CORS_ORIGINS'] ?? '').split(',').filter((part) => part !== '');
  // A path or a trailing slash would never match what a browser sends.
  if (!given.every((part) => check(origin, part).ok && new URL(part).origin === part)) {
    throw new Error('CORS_ORIGINS must be origins separated by commas, such as http://host:3002');
  }
  return given;
}

const webUrl = z.url({ protocol: /^http$/ });

/** The web app that answers what the API does not; undefined when it has its own address. */
export function readWebUrl(env: NodeJS.ProcessEnv): string | undefined {
  const given = env['WEB_URL'];
  if (given === undefined || given === '') return undefined;
  const result = check(webUrl, given);
  if (!result.ok || new URL(result.value).origin !== given) {
    throw new Error(
      'WEB_URL must be an http address without a path, such as http://127.0.0.1:3001',
    );
  }
  return given;
}

/** Names Express knows for the addresses of this machine and of private networks. */
const networks = new Set(['loopback', 'linklocal', 'uniquelocal']);

function isNetwork(text: string): boolean {
  const [address = '', bits, ...rest] = text.split('/');
  const version = isIP(address);
  if (version === 0 || rest.length > 0) return networks.has(text);
  return (
    bits === undefined || (/^\d{1,3}$/.test(bits) && Number(bits) <= (version === 4 ? 32 : 128))
  );
}

/** A comma-separated list of addresses, ranges such as `10.0.0.0/8`, or `loopback`. */
export function readTrustedProxies(env: NodeJS.ProcessEnv): string[] {
  const given = (env['TRUSTED_PROXIES'] ?? '').split(',').filter((part) => part !== '');
  if (!given.every(isNetwork)) {
    throw new Error('TRUSTED_PROXIES must be addresses or ranges separated by commas, or loopback');
  }
  return given;
}

const cacheSeconds = integerText({ min: 0, max: 3600, fallback: 60 });

/** How long a public answer is kept at most; 0 keeps none. */
export function readCacheSeconds(env: NodeJS.ProcessEnv): number {
  const result = check(cacheSeconds, env['CACHE_TTL_SECONDS']);
  if (!result.ok) throw new Error('CACHE_TTL_SECONDS must be an integer from 0 to 3600');
  return result.value;
}

const redisUrl = z.string().regex(/^rediss?:\/\//);

/** The server that processes share answers and notices through; undefined when this one is alone. */
export function readRedisUrl(env: NodeJS.ProcessEnv): string | undefined {
  const given = env['REDIS_URL'];
  if (given === undefined || given === '') return undefined;
  // The message never repeats the value: it may hold a password.
  if (!check(redisUrl, given).ok) throw new Error('REDIS_URL must be a redis:// or rediss:// URL');
  return given;
}

const worker = z.enum(['inside', 'apart']).default('inside');

/** Whether this process also does the jobs, or leaves them to the program `worker`. */
export function readWorker(env: NodeJS.ProcessEnv): 'inside' | 'apart' {
  const result = check(worker, env['WORKER']);
  if (!result.ok) throw new Error('WORKER must be inside or apart');
  return result.value;
}

export function readAutoMigrate(env: NodeJS.ProcessEnv): boolean {
  const result = check(flag, env['AUTO_MIGRATE']);
  if (!result.ok) throw new Error('AUTO_MIGRATE must be true or false');
  return result.value === 'true';
}
