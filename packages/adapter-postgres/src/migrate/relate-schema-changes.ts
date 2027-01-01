import type { Knex } from 'knex';

const CHANGES = 'sys_schema_changes';

const relations = [
  { column: 'actor_id', target: 'sys_users', onDelete: 'set_null' },
  { column: 'base_change_id', target: CHANGES, onDelete: 'no_action' },
] as const;

async function idOf(query: Knex.QueryBuilder, what: string): Promise<number> {
  const ids: unknown[] = await query.pluck('id');
  const [id] = ids;
  if (typeof id !== 'number') throw new Error(`${what}: no record`);
  return id;
}

async function added(query: Knex.QueryBuilder): Promise<number> {
  const rows: { id: number }[] = await query.returning('id');
  const id = rows[0]?.id;
  if (id === undefined) throw new Error('the record was not added');
  return id;
}

/**
 * Gives the history its two foreign keys, and an index that answers "the last applied change"
 * without reading the history. Names of keys and indexes come from record ids.
 */
export async function relateSchemaChanges(db: Knex): Promise<void> {
  await db.transaction(async (trx) => {
    const tableId = (name: string) => idOf(trx('sys_tables').where({ name }), name);
    const changes = await tableId(CHANGES);
    const fieldId = (name: string) =>
      idOf(trx('sys_fields').where({ table_id: changes, name }), name);

    for (const { column, target, onDelete } of relations) {
      // A value that points at nothing could not be kept under a foreign key.
      await trx(CHANGES)
        .whereNotNull(column)
        .whereNotIn(column, trx(target).select('id'))
        .update({ [column]: null });

      const field = await fieldId(column);
      const relation = await added(
        trx('sys_relations').insert({
          field_id: field,
          target_table_id: await tableId(target),
          on_delete: onDelete,
        }),
      );
      await trx.raw(
        `alter table ?? add constraint ?? foreign key (??) references ?? (id) on delete ${onDelete.replace('_', ' ')}`,
        [CHANGES, `sys_r${String(relation)}_fkey`, column, target],
      );
      await trx.raw('create index ?? on ?? (??)', [`sys_f${String(field)}_idx`, CHANGES, column]);
      await trx('sys_fields').where({ id: field }).update({ is_indexed: true });
    }

    const index = await added(trx('sys_indexes').insert({ table_id: changes, is_unique: false }));
    // A null field stands for the `id` column, which has no record.
    for (const [position, field] of [await fieldId('status'), null].entries()) {
      await trx('sys_index_fields').insert({
        index_id: index,
        field_id: field,
        position: position + 1,
        descending: false,
      });
    }
    await trx.raw('create index ?? on ?? (status, id)', [`sys_x${String(index)}`, CHANGES]);
  });
}
