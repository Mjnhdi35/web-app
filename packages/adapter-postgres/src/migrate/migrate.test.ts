import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { readSystemModel, type TableModel } from '@web-app/core';
import knex, { type Knex } from 'knex';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadTable } from '../schema/load-table.ts';
import { migrate, migrations, pendingMigrations } from './migrate.ts';

const url = process.env['DATABASE_URL'];

/** Stands for a later release. */
const later = {
  name: '999-test',
  up: async (db: Knex) => {
    await db.raw('alter table sys_tables add column note text');
  },
};

// Needs a real PostgreSQL. Each test works in its own schema inside a rolled-back transaction.
describe.skipIf(url === undefined)('migrate', () => {
  let db: Knex;
  let trx: Knex.Transaction;
  let model: TableModel[];
  let schemas = 0;

  const emptySchema = async () => {
    schemas += 1;
    const schema = `migrate_test_${String(schemas)}`;
    await trx.raw('create schema ??', [schema]);
    await trx.raw('set local search_path to ??', [schema]);
    return schema;
  };

  /** Columns, constraints and indexes as the database catalog has them. */
  const shapeOf = async (schema: string) => {
    const result: { rows: unknown[] } = await trx.raw(
      `select 'column' as kind, table_name || '.' || column_name || ' ' || data_type || ' ' || is_nullable as item
         from information_schema.columns where table_schema = :schema
       union all
       select 'constraint', conname || ' ' || replace(pg_get_constraintdef(oid), :schema || '.', '')
         from pg_constraint where connamespace = :schema::regnamespace
       union all
       select 'index', replace(indexdef, :schema || '.', '') from pg_indexes where schemaname = :schema
       order by 1, 2`,
      { schema },
    );
    return result.rows;
  };

  beforeAll(async () => {
    db = knex({ client: 'pg', connection: url ?? '' });
    model = await readSystemModel();
    trx = await db.transaction();
  });

  afterAll(async () => {
    await trx.rollback();
    await db.destroy();
  });

  it('brings an empty database to the current model', async () => {
    await emptySchema();
    await expect(migrate(trx)).resolves.toEqual([
      '001-system-tables',
      '002-users',
      '003-roles',
      '004-field-bounds',
      '005-float',
      '006-administrator-role',
      '007-content-fields',
      '008-endpoints',
    ]);
    for (const { name, columns, constraints, indexes, relations, rows } of model) {
      const definition = { name, columns, constraints, indexes, relations };
      await expect(loadTable(trx, name)).resolves.toEqual(definition);
      const stored: unknown[] = await trx(name).select('*').orderBy('id');
      expect(stored).toMatchObject(rows);
    }
    await expect(migrate(trx)).resolves.toEqual([]);
  });

  it('brings an older database to the same schema as an empty one', async () => {
    const older = await emptySchema();
    await migrate(trx);
    await expect(migrate(trx, [...migrations, later])).resolves.toEqual(['999-test']);
    const olderShape = await shapeOf(older);

    const fresh = await emptySchema();
    await migrate(trx, [...migrations, later]);
    await expect(shapeOf(fresh)).resolves.toEqual(olderShape);
  });

  it('adds the user tables to a database that already holds user tables', async () => {
    await emptySchema();
    await migrate(trx, migrations.slice(0, 1));
    // Takes the ids a fresh database would give to sys_users.
    await trx('sys_tables').insert(
      ['product', 'order'].map((name) => ({ name, version: 0, is_system: false })),
    );
    // And an id of a column, so no new record gets the one it was described with.
    await trx.raw(`select nextval(pg_get_serial_sequence('sys_fields', 'id'))
      from generate_series(1, 20)`);
    await expect(migrate(trx)).resolves.toEqual([
      '002-users',
      '003-roles',
      '004-field-bounds',
      '005-float',
      '006-administrator-role',
      '007-content-fields',
      '008-endpoints',
    ]);
    const added = ['sys_roles', 'sys_users', 'sys_sessions', 'sys_tokens'];
    const endpoints = model.map((table) => table.name).filter((n) => n.startsWith('sys_endpoint'));
    for (const name of [...added, 'sys_permissions', 'sys_permission_fields', ...endpoints]) {
      const expected = model.find((table) => table.name === name);
      const loaded = await loadTable(trx, name);
      expect(loaded?.columns).toEqual(expected?.columns);
      // The names follow the ids, which are others in this database.
      const unnamed = (constraints: typeof loaded) =>
        constraints?.constraints.map((constraint) => ({ ...constraint, name: '' }));
      expect(unnamed(loaded)).toEqual(unnamed(expected));
    }
  });

  it('names a database that an older model made, and changes nothing in it', async () => {
    await emptySchema();
    // What the model before third normal form left behind: the same history, other tables.
    await trx.raw('create table sys_migrations (id serial, name text)');
    await trx('sys_migrations').insert({ name: '001-system-tables' });
    await trx.raw('create table sys_tables (id integer)');

    await expect(pendingMigrations(trx)).rejects.toThrow('older, unreleased version');
    await expect(migrate(trx)).rejects.toThrow('older, unreleased version');
    await expect(trx.schema.hasTable('sys_migrations_lock')).resolves.toBe(false);
  });

  it('refuses system tables that no migration made', async () => {
    await emptySchema();
    await trx.raw('create table sys_tables (id integer)');
    await expect(migrate(trx)).rejects.toThrow('not created by a migration');
  });
});

// A database that ran a file keeps what it made, so a later edit never reaches it.
describe('the migration files', () => {
  it.each([
    ['001-system-tables', 'b7d9ad2457b122ce422fd5369a71cdeee22dbccbf100cc4fa27db46aa5f0600d'],
    ['002-users', 'a974684499b42bb373bd9b8029064c9d1c67846badf1c3ef202ac43e94b5c07e'],
    ['003-roles', 'db58a986f78e2ed083a733ca01c96e4dc7f9e25ea7ac92741adcc75441d9305b'],
    ['008-endpoints', '2cede54651b272eadb007fa2c300f4ed8d6d26afc2e7c7a02a8d812b49ee4924'],
  ])('%s is as it was released; add a new migration instead', async (name, digest) => {
    const file = new URL(`../../migrations/${name}.json`, import.meta.url);
    const content = (await readFile(file, 'utf8')).replaceAll('\r\n', '\n');
    expect(createHash('sha256').update(content).digest('hex')).toBe(digest);
  });

  it('are the migrations that read one; the others are code', () => {
    expect(migrations.map((migration) => migration.name)).toEqual([
      '001-system-tables',
      '002-users',
      '003-roles',
      '004-field-bounds',
      '005-float',
      '006-administrator-role',
      '007-content-fields',
      '008-endpoints',
    ]);
  });
});
