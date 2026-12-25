import type { Adapter } from '@web-app/core';
import knex from 'knex';
import { loadTable } from './load-table.ts';
import { migrate } from './migrate.ts';

export function createPostgresAdapter(url: string): Adapter {
  const db = knex({ client: 'pg', connection: url });
  return {
    migrate: () => migrate(db),
    loadTable: (name) =>
      db.transaction((trx) => loadTable(trx, name), {
        isolationLevel: 'repeatable read',
        readOnly: true,
      }),
    close: () => db.destroy(),
  };
}
