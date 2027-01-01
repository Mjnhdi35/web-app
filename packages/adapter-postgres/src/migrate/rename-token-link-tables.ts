import type { Knex } from 'knex';

const tables = [
  ['sys_tokens', 'sys_api_tokens'],
  ['sys_links', 'sys_many_to_many'],
] as const;

const columns = [
  ['near_relation_id', 'source_relation_id'],
  ['far_relation_id', 'target_relation_id'],
] as const;

export async function renameTokenAndLinkTables(db: Knex): Promise<void> {
  await db.transaction(async (trx) => {
    for (const [from, to] of tables) {
      await trx.schema.renameTable(from, to);
      await trx.raw('alter sequence ?? rename to ??', [`${from}_id_seq`, `${to}_id_seq`]);
      await trx('sys_tables').where({ name: from }).update({ name: to });
    }
    for (const [from, to] of columns) {
      await trx.schema.alterTable('sys_many_to_many', (builder) => {
        builder.renameColumn(from, to);
      });
      await trx('sys_fields')
        .where({ name: from })
        .whereIn('table_id', trx('sys_tables').select('id').where({ name: 'sys_many_to_many' }))
        .update({ name: to });
    }
  });
}
