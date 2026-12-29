import { readSystemModel, type TableModel } from '@web-app/core';
import knex, { type Knex } from 'knex';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadTable, tableVersion } from './load-table.ts';
import { migrate } from '../migrate/migrate.ts';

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
    await migrate(trx);
  });

  afterAll(async () => {
    await trx.rollback();
    await db.destroy();
  });

  it('reads back every system table as the model describes it', async () => {
    for (const { name, columns, constraints, indexes, relations } of model) {
      const definition = { name, columns, constraints, indexes, relations };
      await expect(loadTable(trx, name)).resolves.toEqual(definition);
    }
  });

  it('reads only records it found by a key', async () => {
    const statements: string[] = [];
    const collect = (query: { sql: string }) => statements.push(query.sql);
    trx.on('query', collect);
    await loadTable(trx, 'sys_relations');
    trx.removeListener('query', collect);
    expect(statements.length).toBeGreaterThan(0);
    for (const sql of statements) expect(sql).toMatch(/ where "(id|name|\w+_id)" in /);
  });

  it('changes the version of a table when its record does', async () => {
    const before = await tableVersion(trx, 'sys_indexes');
    await expect(tableVersion(trx, 'sys_indexes')).resolves.toBe(before);
    await trx('sys_tables').where({ name: 'sys_indexes' }).increment('version', 1);
    await expect(tableVersion(trx, 'sys_indexes')).resolves.not.toBe(before);
    await expect(tableVersion(trx, 'sys_missing')).resolves.toBeUndefined();
  });

  it('returns nothing for an unknown table', async () => {
    await expect(loadTable(trx, 'sys_missing')).resolves.toBeUndefined();
  });

  it('numbers new records after the described ones', async () => {
    await expect(
      attempt(async (savepoint) => {
        await savepoint('sys_tables').insert({ name: 'product', version: 0, is_system: false });
      }),
    ).resolves.toBeUndefined();
  });

  /** The name the database gives in its refusal, taken from the model. */
  const constraintOn = (
    table: string,
    kind: 'unique' | 'check' | 'foreign_key',
    column: string,
  ) => {
    const found = model
      .find((own) => own.name === table)
      ?.constraints.find((constraint) =>
        constraint.kind === 'check'
          ? 'column' in constraint.condition && constraint.condition.column === column
          : constraint.kind === kind && constraint.columns.join() === column,
      );
    if (found === undefined) throw new Error(`${table}: no ${kind} on ${column}`);
    return found.name;
  };
  const field = {
    table_id: 1,
    name: 'x',
    position: 99,
    type: 'text',
    nullable: true,
    is_unique: false,
    is_indexed: false,
    is_system: false,
    hidden: false,
  };

  it.each([
    [
      'a duplicate name',
      'sys_tables',
      { name: 'sys_fields', version: 0, is_system: false },
      (): string => constraintOn('sys_tables', 'unique', 'name'),
    ],
    [
      'an unknown column type',
      'sys_fields',
      { ...field, type: 'money' },
      (): string => constraintOn('sys_fields', 'check', 'type'),
    ],
    [
      'a field of a missing table',
      'sys_fields',
      { ...field, table_id: 999 },
      (): string => constraintOn('sys_fields', 'foreign_key', 'table_id'),
    ],
    [
      'a relation without a target',
      'sys_relations',
      { field_id: 1, on_delete: 'cascade' },
      (): string => 'target_table_id',
    ],
    [
      'an unknown option',
      'sys_field_options',
      { field_id: 1, key: 'step', value: '1' },
      (): string => constraintOn('sys_field_options', 'check', 'key'),
    ],
  ])('refuses %s', async (_case, table, record, constraint) => {
    await expect(attempt((savepoint) => savepoint(table).insert(record))).rejects.toThrow(
      constraint(),
    );
  });
});
