import type { Knex } from 'knex';
import { addSystemColumns } from './add-system-columns.ts';

/**
 * The name people see for a table, and the field that names one of its records. No foreign
 * key: `sys_tables` and `sys_fields` would refer to each other.
 */
export async function addTableLabels(db: Knex): Promise<void> {
  await addSystemColumns(db, [
    { table: 'sys_tables', name: 'label', type: 'string', length: 100 },
    { table: 'sys_tables', name: 'display_field_id', type: 'integer' },
  ]);
}
