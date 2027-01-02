import type { Notices } from './notices.ts';

/** Within one process. */
export class LocalNotices implements Notices {
  readonly #listeners = new Set<(names: readonly string[]) => void>();

  tell(names: readonly string[]): Promise<void> {
    for (const listener of this.#listeners) listener(names);
    return Promise.resolve();
  }

  listen(listener: (names: readonly string[]) => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }
}
