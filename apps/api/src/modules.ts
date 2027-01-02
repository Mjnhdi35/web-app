/** The modules every installation has, in the order of design 0006. */
import type { Adapter } from '@web-app/database';
import { type DefinitionCache, readSystemModel, USERS } from '@web-app/metadata';
import { UsersModel } from '@web-app/identity';
import type { Module } from '@web-app/kernel';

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
