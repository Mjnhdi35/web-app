import type { Knex } from 'knex';
import { addSystemColumns } from './add-system-columns.ts';

/** What identifies the records of a table; empty means a number, as every table had before. */
export async function addTableIdType(db: Knex): Promise<void> {
  await addSystemColumns(db, [
    { table: 'sys_tables', name: 'id_type', type: 'string', length: 20 },
  ]);
}
