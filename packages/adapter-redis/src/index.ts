/** The only importer of a Redis client (ADR 0023). Redis and Valkey speak the same protocol. */
import type { Cache } from '@web-app/cache';
import type { Notices } from '@web-app/notices';
import { Connection } from './connection.ts';
import { RedisCache } from './redis-cache.ts';
import { RedisNotices } from './redis-notices.ts';

export interface Redis {
  readonly cache: Cache;
  readonly notices: Notices;
  close(): void;
}

export async function connectRedis(url: string, log: (line: string) => void): Promise<Redis> {
  const commands = new Connection(url, log);
  const subscriber = new Connection(url, log);
  const close = () => {
    commands.close();
    subscriber.close();
  };
  const notices = new RedisNotices(commands);
  try {
    await commands.open();
    await subscriber.open();
    await notices.start(subscriber);
  } catch (error) {
    close();
    throw error;
  }
  return { cache: new RedisCache(commands), notices, close };
}
