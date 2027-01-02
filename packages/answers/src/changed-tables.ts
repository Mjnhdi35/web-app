import type { Adapter } from '@web-app/database';
import { type DefinitionCache, RevisionCache } from '@web-app/metadata';
import { reachedFrom } from './reached.ts';
import type { Written } from './watched.ts';

/** Says which developer tables a commit changed, those the database changed itself included. */
export class ChangedTables {
  readonly #adapter: Adapter;
  readonly #definitions: DefinitionCache;
  readonly #reached = new RevisionCache<string[]>();

  constructor(adapter: Adapter, definitions: DefinitionCache) {
    this.#adapter = adapter;
    this.#definitions = definitions;
  }

  async by({ tables, emptied }: Written): Promise<string[]> {
    const changed = new Set(tables);
    for (const table of emptied) {
      for (const other of await this.#reachedFrom(table)) changed.add(other);
    }
    // Endpoints show no system table.
    return [...changed].filter((table) => !table.startsWith('sys_'));
  }

  async #reachedFrom(table: string): Promise<readonly string[]> {
    try {
      const revision = await this.#definitions.revision();
      const found = await this.#reached.get(revision, table, () =>
        this.#adapter.readSchema((reader) => reachedFrom(reader, table)),
      );
      return found ?? [];
    } catch {
      // The write is done, so it must not be reported as failed. Time ends the other answers.
      return [];
    }
  }
}
