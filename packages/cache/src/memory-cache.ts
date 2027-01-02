import { randomUUID } from 'node:crypto';
import { BoundedMap } from '@web-app/structures/bounded-map';
import type { Cache } from './cache.ts';

interface Entry {
  readonly value: string;
  readonly until: number;
}

export interface MemoryCacheOptions {
  /** How many characters are kept, keys included. */
  readonly size?: number;
  readonly now?: () => number;
}

/** For one process alone: nobody else can renew a name here. */
export class MemoryCache implements Cache {
  readonly #entries: BoundedMap<string, Entry>;
  readonly #versions = new BoundedMap<string, string>(10_000);
  readonly #now: () => number;

  constructor({ size = 32_000_000, now = Date.now }: MemoryCacheOptions = {}) {
    this.#entries = new BoundedMap(size, (key, { value }) => key.length + value.length);
    this.#now = now;
  }

  get(key: string): Promise<string | undefined> {
    const entry = this.#entries.get(key);
    if (entry === undefined || entry.until > this.#now()) return Promise.resolve(entry?.value);
    this.#entries.delete(key);
    return Promise.resolve(undefined);
  }

  set(key: string, value: string, seconds: number): Promise<void> {
    this.#entries.set(key, { value, until: this.#now() + seconds * 1000 });
    return Promise.resolve();
  }

  version(name: string): Promise<string> {
    const version = this.#versions.get(name) ?? randomUUID();
    this.#versions.set(name, version);
    return Promise.resolve(version);
  }

  renew(names: readonly string[]): Promise<void> {
    for (const name of names) this.#versions.delete(name);
    return Promise.resolve();
  }
}
