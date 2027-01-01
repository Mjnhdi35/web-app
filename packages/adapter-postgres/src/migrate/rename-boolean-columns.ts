import type { Knex } from 'knex';

const renames = [
  ['sys_fields', 'nullable', 'is_nullable'],
  ['sys_fields', 'hidden', 'is_hidden'],
  ['sys_users', 'disabled', 'is_disabled'],
  ['sys_roles', 'administrator', 'is_administrator'],
] as const;

/** Also renames the field records, which is what the core reads a table's columns from. */
export async function renameBooleanColumns(db: Knex): Promise<void> {
  await db.transaction(async (trx) => {
    for (const [table, from, to] of renames) {
      await trx.schema.alterTable(table, (builder) => {
        builder.renameColumn(from, to);
      });
      await trx('sys_fields')
        .where({ name: from })
        .whereIn('table_id', trx('sys_tables').select('id').where({ name: table }))
        .update({ name: to });
    }
  });
}
