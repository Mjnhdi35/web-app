import { FIELD_OPTIONS, FIELDS, TABLES } from '@web-app/core';
import type { Knex } from 'knex';

/** A role may make its users administrators (ADR 0020). */
export async function addAdministratorRole(db: Knex): Promise<void> {
  const table: unknown = await db(TABLES).where({ name: 'sys_roles' }).first('id');
  if (typeof table !== 'object' || table === null || !('id' in table)) {
    throw new Error('sys_roles: not described');
  }
  const inserted: unknown[] = await db(FIELDS)
    .insert({
      table_id: table.id,
      name: 'administrator',
      position: 3,
      type: 'boolean',
      nullable: false,
      is_unique: false,
      is_indexed: false,
      is_system: true,
      hidden: false,
    })
    .returning('id');
  const [field] = inserted;
  if (typeof field !== 'object' || field === null || !('id' in field)) {
    throw new Error('sys_roles.administrator: no id');
  }
  await db(FIELD_OPTIONS).insert({
    field_id: field.id,
    key: 'default',
    value: JSON.stringify(false),
  });
  await db.schema.alterTable('sys_roles', (roles) => {
    roles.boolean('administrator').notNullable().defaultTo(false);
  });
}
