import { randomUUID } from 'node:crypto';
import type { Cache } from '@web-app/cache';
import type { Connection } from './connection.ts';

const PREFIX = 'wa:';
/** Far longer than an answer is kept. A version that ends early only loses the answers under it. */
const VERSION_SECONDS = 86_400;

const versionKey = (name: string) => `${PREFIX}version:${name}`;

export class RedisCache implements Cache {
  readonly #connection: Connection;

  constructor(connection: Connection) {
    this.#connection = connection;
  }

  async get(key: string): Promise<string | undefined> {
    const found = await this.#connection.quietly((client) => client.get(`${PREFIX}${key}`));
    return found ?? undefined;
  }

  async set(key: string, value: string, seconds: number): Promise<void> {
    await this.#connection.quietly((client) =>
      client.set(`${PREFIX}${key}`, value, { expiration: { type: 'EX', value: seconds } }),
    );
  }

  /** One command, so that processes that ask together are given the same one. */
  async version(name: string): Promise<string> {
    const made = randomUUID();
    const found = await this.#connection.quietly((client) =>
      client.set(versionKey(name), made, {
        condition: 'NX',
        GET: true,
        expiration: { type: 'EX', value: VERSION_SECONDS },
      }),
    );
    return found ?? made;
  }

  async renew(names: readonly string[]): Promise<void> {
    await this.#connection.quietly((client) => client.del(names.map(versionKey)));
  }
}
