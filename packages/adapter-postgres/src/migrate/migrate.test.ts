import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { TableModel } from '@web-app/model';
import { readSystemModel } from '@web-app/metadata';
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
      '001-baseline',
      '002-schema-history-names',
      '003-boolean-column-names',
      '004-field-options',
      '005-token-and-link-names',
      '006-schema-change-relations',
      '007-record-times',
      '008-table-labels',
      '009-table-id-type',
      '010-sign-in-attempts',
      '011-write-keys',
      '012-jobs',
      '013-revision',
    ]);
    for (const { name, columns, constraints, indexes, relations, rows } of model) {
      const definition = { name, columns, constraints, indexes, relations };
      await expect(loadTable(trx, name)).resolves.toEqual(definition);
      const stored: unknown[] = await trx(name).select('*').orderBy('id');
      expect(stored).toMatchObject(rows);
    }
    await expect(migrate(trx)).resolves.toEqual([]);
  });

  it('keeps the history of schema changes under the new table names', async () => {
    await emptySchema();
    await migrate(trx, migrations.slice(0, 1));
    await trx('sys_changes').insert({
      request: '{}',
      status: 'applied',
      created_at: new Date(),
    });

    await expect(migrate(trx, migrations.slice(0, 2))).resolves.toEqual([
      '002-schema-history-names',
    ]);

    const kept: unknown[] = await trx('sys_schema_changes').pluck('status');
    expect(kept).toEqual(['applied']);
    await expect(trx.schema.hasTable('sys_changes')).resolves.toBe(false);
  });

  it('keeps the values of the renamed boolean columns', async () => {
    await emptySchema();
    await migrate(trx, migrations.slice(0, 2));
    await trx('sys_roles').insert({ name: 'owner', administrator: true });

    await expect(migrate(trx, migrations.slice(0, 3))).resolves.toEqual([
      '003-boolean-column-names',
    ]);

    const kept: unknown[] = await trx('sys_roles').pluck('is_administrator');
    expect(kept).toEqual([true]);
  });

  it('keeps every setting of a field, falsy defaults included', async () => {
    await emptySchema();
    await migrate(trx, migrations.slice(0, 3));
    const settings = [false, 0, ''].map((value, i) => ({ name: `x${String(i)}`, value }));
    for (const [i, { name, value }] of settings.entries()) {
      const added: unknown[] = await trx('sys_fields')
        .insert({
          table_id: 1,
          name,
          position: 90 + i,
          type: 'text',
          is_nullable: true,
          is_unique: false,
          is_indexed: false,
          is_system: false,
          is_hidden: false,
        })
        .returning('id');
      const [row] = added;
      await trx('sys_field_options').insert({
        field_id: (row as { id: number }).id, // eslint-disable-line @typescript-eslint/consistent-type-assertions -- the returned row
        key: 'default',
        value: JSON.stringify(value),
      });
    }

    await expect(migrate(trx, migrations.slice(0, 4))).resolves.toEqual(['004-field-options']);

    const kept: unknown[] = await trx('sys_fields')
      .whereIn('name', ['x0', 'x1', 'x2'])
      .orderBy('name')
      .pluck('options');
    expect(kept).toEqual([{ default: false }, { default: 0 }, { default: '' }]);
    await expect(trx.schema.hasTable('sys_field_options')).resolves.toBe(false);
  });

  it('keeps machine tokens, and drops an actor that no user is', async () => {
    await emptySchema();
    await migrate(trx, migrations.slice(0, 4));
    const users: { id: number }[] = await trx('sys_users')
      .insert({ email: 'a@b.test', password_hash: 'x', is_disabled: false, failed_sign_ins: 0 })
      .returning('id');
    await trx('sys_tokens').insert({ user_id: users[0]?.id, name: 'ci', token_digest: 'd' });
    await trx('sys_schema_changes').insert({
      actor_id: 999,
      request: '{}',
      status: 'applied',
      created_at: new Date(),
    });

    await migrate(trx);

    await expect(trx('sys_api_tokens').pluck('name')).resolves.toEqual(['ci']);
    await expect(trx('sys_schema_changes').pluck('actor_id')).resolves.toEqual([null]);
  });

  it('keeps records and leaves their times and labels empty', async () => {
    await emptySchema();
    await migrate(trx, migrations.slice(0, 6));
    await trx('sys_roles').insert({ name: 'owner', is_administrator: true });

    await expect(migrate(trx)).resolves.toEqual([
      '007-record-times',
      '008-table-labels',
      '009-table-id-type',
      '010-sign-in-attempts',
      '011-write-keys',
      '012-jobs',
      '013-revision',
    ]);

    await expect(trx('sys_roles').select('name', 'created_at', 'updated_at')).resolves.toEqual([
      { name: 'owner', created_at: null, updated_at: null },
    ]);
    const labelled: unknown[] = await trx('sys_tables').whereNotNull('label');
    expect(labelled).toEqual([]);
  });

  it('refuses a field of a developer that has the name of a new one', async () => {
    await emptySchema();
    await migrate(trx, migrations.slice(0, 6));
    await trx('sys_fields').insert({
      table_id: 12,
      name: 'created_at',
      position: 90,
      type: 'text',
      is_nullable: true,
      is_unique: false,
      is_indexed: false,
      is_system: false,
      is_hidden: false,
      options: '{}',
    });
    await expect(migrate(trx)).rejects.toThrow('sys_users.created_at exists already');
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

  it('names a database that the replaced migrations made, and changes nothing in it', async () => {
    await emptySchema();
    await trx.raw('create table sys_migrations (id serial, name text)');
    await trx('sys_migrations').insert({ name: '001-system-tables' });
    await trx.raw('create table sys_tables (id integer)');
    await trx.raw('create table sys_fields (id integer)');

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
  it.each([['001-baseline', '7baeda58c000cfd8249566e4dc0e1a551d4f53e8c76a761bfb90937dabcf5cdb']])(
    '%s is as it was released; add a new migration instead',
    async (name, digest) => {
      const file = new URL(`../../migrations/${name}.json`, import.meta.url);
      const content = (await readFile(file, 'utf8')).replaceAll('\r\n', '\n');
      expect(createHash('sha256').update(content).digest('hex')).toBe(digest);
    },
  );

  it('are all pinned when they read one', () => {
    expect(migrations.map((migration) => migration.name)).toEqual([
      '001-baseline',
      '002-schema-history-names',
      '003-boolean-column-names',
      '004-field-options',
      '005-token-and-link-names',
      '006-schema-change-relations',
      '007-record-times',
      '008-table-labels',
      '009-table-id-type',
      '010-sign-in-attempts',
      '011-write-keys',
      '012-jobs',
      '013-revision',
    ]);
  });
});
