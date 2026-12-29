import { FIELD_OPTIONS, names, TABLES } from '@web-app/core';
import type { Knex } from 'knex';

const KEYS = ['length', 'precision', 'scale', 'default', 'min', 'max'];

function idOf(row: unknown, what: string): number {
  if (typeof row !== 'object' || row === null || !('id' in row)) {
    throw new Error(`${what}: not described`);
  }
  return Number(row.id);
}

/** Widens the keys a field option may have, in the database and in its description. */
export async function addBounds(db: Knex): Promise<void> {
  const table = idOf(await db(TABLES).where({ name: FIELD_OPTIONS }).first('id'), FIELD_OPTIONS);
  const check: unknown = await db('sys_checks').where({ table_id: table }).first('id', 'condition');
  const id = idOf(check, `the check of ${FIELD_OPTIONS}`);
  if (typeof check !== 'object' || check === null || !('condition' in check)) {
    throw new Error(`the check of ${FIELD_OPTIONS}: no condition`);
  }
  const { condition } = check;
  if (typeof condition !== 'object' || condition === null) {
    throw new Error(`the check of ${FIELD_OPTIONS}: no condition`);
  }
  await db('sys_checks')
    .where({ id })
    .update({ condition: JSON.stringify({ ...condition, value: KEYS }) });
  const list = KEYS.map((key) => `'${key}'`).join(', ');
  await db.raw(`alter table ?? drop constraint ??, add constraint ?? check ("key" in (${list}))`, [
    FIELD_OPTIONS,
    names.check(id),
    names.check(id),
  ]);
}
