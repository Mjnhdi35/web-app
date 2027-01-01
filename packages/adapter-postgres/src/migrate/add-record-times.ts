import type { Knex } from 'knex';
import { addSystemColumns } from './add-system-columns.ts';

const tables = ['sys_tables', 'sys_users', 'sys_roles', 'sys_api_tokens', 'sys_endpoints'];

/** When a record was made and last changed; empty for records made before this. */
export async function addRecordTimes(db: Knex): Promise<void> {
  await addSystemColumns(
    db,
    tables.flatMap((table) =>
      (['created_at', 'updated_at'] as const).map((name) => ({
        table,
        name,
        type: 'datetime' as const,
      })),
    ),
  );
}
