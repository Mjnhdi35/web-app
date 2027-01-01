import type { Adapter } from '../database/adapter.ts';
import type { TableDefinition } from '../model/definition.ts';

export interface CacheOptions {
  readonly maxTables?: number;
  /** How long a definition is used before its version is asked again. Keep it under 5 seconds. */
  readonly checkEveryMs?: number;
  readonly now?: () => number;
}

interface Entry {
  readonly definition: TableDefinition;
  readonly version: string;
  readonly checkedAt: number;
}

export interface DefinitionCache {
  get(name: string): Promise<TableDefinition | undefined>;
  /** For an instance that has just changed the definitions itself. */
  clear(): void;
}

/** Definitions loaded one table at a time, and reloaded only when that table's version moves. */
export function createDefinitionCache(
  adapter: Pick<Adapter, 'loadTable' | 'tableVersion'>,
  { maxTables = 1000, checkEveryMs = 2000, now = Date.now }: CacheOptions = {},
): DefinitionCache {
  // A Map keeps insertion order, so the first key is the one used longest ago.
  const entries = new Map<string, Entry>();

  const keep = (name: string, entry: Entry) => {
    entries.delete(name);
    entries.set(name, entry);
    const oldest = entries.keys().next();
    if (entries.size > maxTables && !oldest.done) entries.delete(oldest.value);
    return entry.definition;
  };

  return {
    clear() {
      entries.clear();
    },

    async get(name) {
      // Taken before asking, so the age never hides the time the question took.
      const askedAt = now();
      const known = entries.get(name);
      if (known !== undefined) {
        if (askedAt - known.checkedAt < checkEveryMs) return keep(name, known);
        if ((await adapter.tableVersion(name)) === known.version) {
          return keep(name, { ...known, checkedAt: askedAt });
        }
      }
      const loaded = await adapter.loadTable(name);
      if (loaded === undefined) {
        entries.delete(name);
        return undefined;
      }
      return keep(name, { ...loaded, checkedAt: askedAt });
    },
  };
}
