import type { Adapter } from '@web-app/core';
import knex from 'knex';
import { createSystemTables } from './bootstrap.ts';
import { loadTable } from './load-table.ts';

export function createPostgresAdapter(url: string): Adapter {
  const db = knex({ client: 'pg', connection: url });
  return {
    createSystemTables: (tables) => createSystemTables(db, tables),
    loadTable: (name) =>
      db.transaction((trx) => loadTable(trx, name), {
        isolationLevel: 'repeatable read',
        readOnly: true,
      }),
    close: () => db.destroy(),
  };
}
