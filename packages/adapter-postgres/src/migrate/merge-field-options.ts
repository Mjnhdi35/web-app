import type { Knex } from 'knex';

const OLD = 'sys_field_options';

/** The settings of a field move from one record each into `sys_fields.options`. */
export async function mergeFieldOptions(db: Knex): Promise<void> {
  await db.transaction(async (trx) => {
    await trx.raw('alter table sys_fields add column options jsonb');
    await trx.raw(
      `update sys_fields set options = coalesce(
         (select jsonb_object_agg(o.key, o.value) from sys_field_options o where o.field_id = sys_fields.id),
         '{}'::jsonb)`,
    );
    await trx.raw('alter table sys_fields alter column options set not null');
    await trx.schema.dropTable(OLD);

    // The records that described the dropped table, referring ones first.
    const table = trx('sys_tables').select('id').where({ name: OLD });
    const fields = trx('sys_fields').select('id').whereIn('table_id', table);
    const indexes = trx('sys_indexes').select('id').whereIn('table_id', table);
    await trx('sys_permissions').whereIn('table_id', table).delete();
    await trx('sys_endpoints').whereIn('table_id', table).delete();
    await trx('sys_index_fields').whereIn('index_id', indexes).delete();
    await trx('sys_indexes').whereIn('table_id', table).delete();
    await trx('sys_checks').whereIn('table_id', table).delete();
    await trx('sys_relations').whereIn('field_id', fields).delete();
    await trx('sys_fields').whereIn('table_id', table).delete();
    await trx('sys_tables').where({ name: OLD }).delete();

    const owner: unknown[] = await trx('sys_tables').where({ name: 'sys_fields' }).pluck('id');
    const [tableId] = owner;
    if (typeof tableId !== 'number') throw new Error('sys_fields has no record in sys_tables');
    const last: unknown[] = await trx('sys_fields')
      .where({ table_id: tableId })
      .orderBy('position', 'desc')
      .limit(1)
      .pluck('position');
    await trx('sys_fields').insert({
      table_id: tableId,
      name: 'options',
      position: Number(last[0]) + 1,
      type: 'json',
      is_nullable: false,
      is_unique: false,
      is_indexed: false,
      is_system: true,
      is_hidden: false,
      options: '{}',
    });
  });
}
