import { SingleFlight } from '@web-app/flow-control/single-flight';
import { BoundedMap } from '@web-app/structures/bounded-map';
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

/** What is known since the last time everything was forgotten. */
interface Known {
  readonly entries: BoundedMap<string, Entry>;
  readonly asking: SingleFlight<string, TableDefinition | undefined>;
}

/** Definitions loaded one table at a time, and reloaded only when that table's version moves. */
export function createDefinitionCache(
  adapter: Pick<Adapter, 'loadTable' | 'tableVersion'>,
  { maxTables = 1000, checkEveryMs = 2000, now = Date.now }: CacheOptions = {},
): DefinitionCache {
  const nothing = (): Known => ({
    entries: new BoundedMap(maxTables),
    asking: new SingleFlight(),
  });
  let known = nothing();

  const ask = async (name: string, { entries }: Known): Promise<TableDefinition | undefined> => {
    // Taken before asking, so the age never hides the time the question took.
    const checkedAt = now();
    const entry = entries.get(name);
    if (entry !== undefined && (await adapter.tableVersion(name)) === entry.version) {
      entries.set(name, { ...entry, checkedAt });
      return entry.definition;
    }
    const loaded = await adapter.loadTable(name);
    if (loaded === undefined) entries.delete(name);
    else entries.set(name, { ...loaded, checkedAt });
    return loaded?.definition;
  };

  return {
    // Replaced, not emptied: a load that began before a change must not be joined or kept after it.
    clear() {
      known = nothing();
    },

    async get(name) {
      const current = known;
      const entry = current.entries.get(name);
      if (entry !== undefined && now() - entry.checkedAt < checkEveryMs) return entry.definition;
      return current.asking.run(name, () => ask(name, current));
    },
  };
}
