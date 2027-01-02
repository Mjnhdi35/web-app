import { SingleFlight } from '@web-app/flow-control/single-flight';
import { BoundedMap } from '@web-app/structures/bounded-map';

interface Known<V> {
  readonly revision: number;
  readonly values: BoundedMap<string, V>;
  readonly asking: SingleFlight<string, V | undefined>;
}

/** What was worked out from the metadata, all forgotten when its revision is another one. */
export class RevisionCache<V> {
  readonly #limit: number;
  #known: Known<V> | undefined;

  constructor(limit = 1000) {
    this.#limit = limit;
  }

  /**
   * `revision` was read before this call, so what `load` reads is at least as new. What is not
   * there is not remembered: names that strangers make up would push out the real ones.
   */
  async get(
    revision: number,
    key: string,
    load: () => Promise<V | undefined>,
  ): Promise<V | undefined> {
    // Replaced, not emptied: a load that began under another revision must not be joined or kept.
    if (this.#known?.revision !== revision) {
      this.#known = {
        revision,
        values: new BoundedMap(this.#limit),
        asking: new SingleFlight(),
      };
    }
    const { values, asking } = this.#known;
    const value = values.get(key);
    if (value !== undefined) return value;
    return asking.run(key, async () => {
      const loaded = await load();
      if (loaded !== undefined) values.set(key, loaded);
      return loaded;
    });
  }
}
