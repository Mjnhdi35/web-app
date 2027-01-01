/** The modules of the core, in the order of design 0006. */
import type { Adapter } from '../database/adapter.ts';
import { UsersModel } from '../identity/user.ts';
import type { DefinitionCache } from '../metadata/cache.ts';
import { readSystemModel } from '../metadata/system-model.ts';
import { USERS } from '../metadata/system-tables.ts';
import type { Module } from './kernel.ts';

export interface DatabaseOptions {
  /** Without it a database that lags is refused (ADR 0016). */
  readonly autoMigrate?: boolean | undefined;
  readonly log?: ((line: string) => void) | undefined;
}

export function databaseModule(
  adapter: Adapter,
  { autoMigrate = false, log }: DatabaseOptions = {},
): Module {
  return {
    name: 'database',
    async bootstrap() {
      const pending = await adapter.pendingMigrations();
      // A database that is ahead has nothing pending and is left alone.
      if (pending.length === 0) return;
      if (!autoMigrate) {
        throw new Error(`the database lacks ${pending.join(', ')}; run db:migrate`);
      }
      const applied = await adapter.migrate();
      if (applied.length > 0) log?.(`applied: ${applied.join(', ')}`);
    },
    destroy: () => adapter.close(),
  };
}

/** Loads the system models one by one. Tables of the developer load on first use. */
export function modelsModule(definitions: DefinitionCache): Module {
  return {
    name: 'models',
    needs: ['database'],
    register: (registry) => {
      registry.model(USERS, UsersModel);
    },
    async bootstrap() {
      for (const { name } of await readSystemModel()) {
        if ((await definitions.get(name)) === undefined) {
          throw new Error(`${name}: the database does not describe it`);
        }
      }
    },
  };
}
