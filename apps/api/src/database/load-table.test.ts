import { readFileSync } from 'node:fs';
import knex, { type Knex } from 'knex';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createSystemTables } from './bootstrap.ts';
import { loadTable } from './load-table.ts';
import { parseSchema } from './schema.ts';

const url = process.env['DATABASE_URL'];
const file = new URL('../../bootstrap.json', import.meta.url);

// Needs a real PostgreSQL. Everything happens in one transaction that is rolled back.
describe.skipIf(url === undefined)('loadTable', () => {
  let db: Knex;
  let trx: Knex.Transaction;

  beforeAll(async () => {
    db = knex({ client: 'pg', connection: url ?? '' });
    trx = await db.transaction();
    await trx.raw('create schema load_table_test');
    await trx.raw('set local search_path to load_table_test');
    await createSystemTables(trx, parseSchema(JSON.parse(readFileSync(file, 'utf8'))));
  });

  afterAll(async () => {
    await trx.rollback();
    await db.destroy();
  });

  it('reads the columns of sys_tables from the records in sys_columns', async () => {
    await expect(loadTable(trx, 'sys_tables')).resolves.toEqual({
      name: 'sys_tables',
      columns: [
        { name: 'id', type: 'identity', nullable: false, references: null },
        { name: 'name', type: 'string', nullable: false, references: null },
        { name: 'description', type: 'text', nullable: true, references: null },
      ],
    });
  });

  it('reads the columns of sys_columns, which describes itself', async () => {
    await expect(loadTable(trx, 'sys_columns')).resolves.toMatchObject({
      columns: [
        { name: 'id' },
        { name: 'table_id', references: 'sys_tables' },
        { name: 'name' },
        { name: 'type' },
        { name: 'nullable' },
        { name: 'references_table_id', nullable: true, references: 'sys_tables' },
      ],
    });
  });

  it('returns nothing for an unknown table', async () => {
    await expect(loadTable(trx, 'sys_missing')).resolves.toBeUndefined();
  });

  it('refuses a column record that the model cannot hold', async () => {
    await trx('sys_columns').where({ table_id: 1, name: 'name' }).update({ type: 'money' });
    await expect(loadTable(trx, 'sys_tables')).rejects.toThrow('unknown type');
  });
});
