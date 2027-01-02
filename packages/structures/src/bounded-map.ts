/**
 * A map whose entries weigh at most `limit` together: a new one pushes out those unused longest.
 * Each weighs 1 unless `weigh` says otherwise.
 */
export class BoundedMap<K, V> {
  readonly #limit: number;
  readonly #weigh: (key: K, value: V) => number;
  #weight = 0;
  // A Map keeps insertion order, so the first key is the one used longest ago.
  readonly #entries = new Map<K, V>();

  constructor(limit: number, weigh: (key: K, value: V) => number = () => 1) {
    if (!Number.isInteger(limit) || limit < 1) {
      throw new RangeError('a bounded map holds at least one entry');
    }
    this.#limit = limit;
    this.#weigh = weigh;
  }

  get size(): number {
    return this.#entries.size;
  }

  /** Counts as use of the entry. */
  get(key: K): V | undefined {
    const value = this.#entries.get(key);
    if (value !== undefined) {
      this.#entries.delete(key);
      this.#entries.set(key, value);
    }
    return value;
  }

  set(key: K, value: V): void {
    this.delete(key);
    this.#entries.set(key, value);
    this.#weight += this.#weigh(key, value);
    for (const oldest of this.#entries.keys()) {
      if (this.#weight <= this.#limit) return;
      this.delete(oldest);
    }
  }

  delete(key: K): void {
    const value = this.#entries.get(key);
    if (value === undefined) return;
    this.#entries.delete(key);
    this.#weight -= this.#weigh(key, value);
  }
}
