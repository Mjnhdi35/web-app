import type { Knex } from 'knex';

const renames = [
  ['sys_changes', 'sys_schema_changes'],
  ['sys_change_steps', 'sys_schema_change_steps'],
] as const;

/**
 * Constraints and indexes are named from record ids, so they stay. The identity sequence is
 * named from the table and does not follow it.
 */
export async function renameHistoryTables(db: Knex): Promise<void> {
  await db.transaction(async (trx) => {
    for (const [from, to] of renames) {
      await trx.schema.renameTable(from, to);
      await trx.raw('alter sequence ?? rename to ??', [`${from}_id_seq`, `${to}_id_seq`]);
      await trx('sys_tables').where({ name: from }).update({ name: to });
    }
  });
}
