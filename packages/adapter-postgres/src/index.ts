import type { Adapter } from '@web-app/core';
import knex from 'knex';
import { loadTable, tableVersion } from './load-table.ts';
import { migrate } from './migrate.ts';

export function createPostgresAdapter(url: string): Adapter {
  const db = knex({ client: 'pg', connection: url });
  return {
    migrate: () => migrate(db),
    loadTable: (name) =>
      db.transaction(
        async (trx) => {
          const version = await tableVersion(trx, name);
          if (version === undefined) return undefined;
          const definition = await loadTable(trx, name);
          return definition === undefined ? undefined : { definition, version };
        },
        { isolationLevel: 'repeatable read', readOnly: true },
      ),
    tableVersion: (name) => tableVersion(db, name),
    close: () => db.destroy(),
  };
}
