import { readSystemModel, type TableModel } from '@web-app/core';
import knex, { type Knex } from 'knex';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createSystemTables } from './bootstrap.ts';
import { loadTable } from './load-table.ts';

const url = process.env['DATABASE_URL'];

// Needs a real PostgreSQL. Everything happens in one transaction that is rolled back.
describe.skipIf(url === undefined)('system tables', () => {
  let db: Knex;
  let trx: Knex.Transaction;
  let model: TableModel[];

  /** Runs the work in a savepoint, so a refused statement leaves the transaction usable. */
  const attempt = (work: (savepoint: Knex.Transaction) => PromiseLike<unknown>) =>
    trx.transaction(async (savepoint) => {
      await work(savepoint);
    });

  beforeAll(async () => {
    db = knex({ client: 'pg', connection: url ?? '' });
    model = await readSystemModel();
    trx = await db.transaction();
    await trx.raw('create schema system_tables_test');
    await trx.raw('set local search_path to system_tables_test');
    await createSystemTables(trx, model);
  });

  afterAll(async () => {
    await trx.rollback();
    await db.destroy();
  });

  it('reads back every system table as the model describes it', async () => {
    for (const { name, columns, constraints, indexes } of model) {
      const definition = { name, columns, constraints, indexes };
      await expect(loadTable(trx, name)).resolves.toEqual(definition);
    }
  });

  it('returns nothing for an unknown table', async () => {
    await expect(loadTable(trx, 'sys_missing')).resolves.toBeUndefined();
  });

  it('changes nothing on a second run', async () => {
    await expect(createSystemTables(trx, model)).resolves.toBe(false);
  });

  it('numbers new records after the described ones', async () => {
    await expect(
      attempt(async (savepoint) => {
        await savepoint('sys_tables').insert({ name: 'product' });
      }),
    ).resolves.toBeUndefined();
  });

  it.each([
    ['a duplicate name', 'sys_tables', { name: 'sys_columns' }, 'sys_tables_name_key'],
    [
      'an unknown column type',
      'sys_columns',
      { table_id: 1, name: 'x', position: 9, type: 'money', nullable: true },
      'sys_columns_type_check',
    ],
    [
      'a column of a missing table',
      'sys_columns',
      { table_id: 999, name: 'x', position: 1, type: 'text', nullable: true },
      'sys_columns_table_id_fkey',
    ],
    [
      'a foreign key without a target',
      'sys_constraints',
      { table_id: 1, name: 'x', kind: 'foreign_key' },
      'sys_constraints_target_check',
    ],
    [
      'a second version of the whole schema',
      'sys_schema_state',
      { version: 1 },
      'sys_schema_state_global_check',
    ],
  ])('refuses %s', async (_case, table, record, constraint) => {
    await expect(attempt((savepoint) => savepoint(table).insert(record))).rejects.toThrow(
      constraint,
    );
  });
});
