/** Callers that ask for the same key while its work runs share that work and its outcome. */
export class SingleFlight<K, V> {
  readonly #running = new Map<K, Promise<V>>();

  /** A finished key is not remembered, so a failure is tried again by the next caller. */
  run(key: K, work: () => Promise<V>): Promise<V> {
    const running = this.#running.get(key);
    if (running !== undefined) return running;
    const started = this.#finish(key, work);
    this.#running.set(key, started);
    return started;
  }

  async #finish(key: K, work: () => Promise<V>): Promise<V> {
    // Starts after `run` has stored the promise, so work that fails at once is removed too.
    await Promise.resolve();
    try {
      return await work();
    } finally {
      this.#running.delete(key);
    }
  }
}
