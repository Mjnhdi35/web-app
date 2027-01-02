import { SingleFlight } from '@web-app/flow-control/single-flight';
import type { TableDefinition } from '@web-app/model';
import type { Adapter } from '@web-app/database';
import { RevisionCache } from './revision-cache.ts';

export interface CacheOptions {
  readonly maxTables?: number;
  /** How long definitions are used before the revision is asked again. Keep it under 5 seconds. */
  readonly checkEveryMs?: number;
  readonly now?: () => number;
}

export interface DefinitionCache {
  get(name: string): Promise<TableDefinition | undefined>;
  /** Asks the database each time; `get` answers nothing older from then on. */
  revision(): Promise<number>;
  /** For an instance that has just changed the definitions itself. */
  clear(): void;
}

/** Definitions loaded one table at a time, and kept while the revision stays the same. */
export function createDefinitionCache(
  adapter: Pick<Adapter, 'loadTable' | 'revision'>,
  { maxTables = 1000, checkEveryMs = 2000, now = Date.now }: CacheOptions = {},
): DefinitionCache {
  const asking = new SingleFlight<'revision', number>();
  let tables = new RevisionCache<TableDefinition>(maxTables);
  let last: { readonly revision: number; readonly checkedAt: number } | undefined;

  const revision = async (): Promise<number> => {
    // Taken before asking, so the age never hides the time the question took.
    const checkedAt = now();
    const found = await adapter.revision();
    last = { revision: found, checkedAt };
    return found;
  };

  return {
    revision,

    clear() {
      tables = new RevisionCache(maxTables);
      last = undefined;
    },

    async get(name) {
      // Taken first: what is asked before a change must not be kept after it was cleared.
      const own = tables;
      const fresh = last !== undefined && now() - last.checkedAt < checkEveryMs;
      const at = fresh && last ? last.revision : await asking.run('revision', revision);
      return own.get(at, name, () => adapter.loadTable(name));
    },
  };
}
