import { names, TABLES } from '@web-app/core';
import type { Knex } from 'knex';

function idOf(row: unknown, what: string): number {
  if (typeof row !== 'object' || row === null || !('id' in row)) {
    throw new Error(`${what}: not described`);
  }
  return Number(row.id);
}

function conditionOf(row: unknown, table: string) {
  const id = idOf(row, table);
  if (typeof row === 'object' && row !== null && 'condition' in row) {
    const { condition } = row;
    if (typeof condition === 'object' && condition !== null && 'column_id' in condition) {
      return { id, condition, columnId: condition.column_id };
    }
  }
  return { id, condition: {}, columnId: undefined };
}

/**
 * Widens what a system column may hold, in the database and in its description. The column
 * must be the only one of its table with an `in` check.
 */
export async function widenCheck(
  db: Knex,
  table: string,
  column: string,
  values: readonly string[],
): Promise<void> {
  const tableId = idOf(await db(TABLES).where({ name: table }).first('id'), table);
  const fieldId = idOf(
    await db('sys_fields').where({ table_id: tableId, name: column }).first('id'),
    `${table}.${column}`,
  );
  const checks: unknown[] = await db('sys_checks')
    .where({ table_id: tableId })
    .select('id', 'condition');
  const found = checks.map((row) => conditionOf(row, table)).find((c) => c.columnId === fieldId);
  if (found === undefined) throw new Error(`${table}.${column}: no check`);
  await db('sys_checks')
    .where({ id: found.id })
    .update({ condition: JSON.stringify({ ...found.condition, value: values }) });
  const list = values.map((value) => `'${value}'`).join(', ');
  const check = names.check(found.id);
  await db.raw(
    'alter table ?? drop constraint ??, add constraint ?? check (?? in (' + list + '))',
    [table, check, check, column],
  );
}
