import { createSchemaChanges, type SchemaChange, type SchemaChanges } from '@web-app/core';
import knex, { type Knex } from 'knex';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { adapterFor, createPostgresAdapter } from './index.ts';
import { migrate } from './migrate.ts';

const url = process.env['DATABASE_URL'];

type ColumnSpec = Extract<SchemaChange, { kind: 'add_column' }>['column'];

const column = (name: string, type: 'string' | 'integer' = 'string') => ({
  name,
  type,
  nullable: true,
});

const shop: SchemaChange[] = [
  { kind: 'create_table', table: 'product', columns: [column('title')] },
  { kind: 'create_table', table: 'order', columns: [column('customer')] },
  {
    kind: 'create_table',
    table: 'order_item',
    columns: [column('order_id', 'integer'), column('product_id', 'integer')],
  },
];

// Needs a real PostgreSQL. Each test runs in a transaction that is rolled back.
describe.skipIf(url === undefined)('schema changes', () => {
  let db: Knex;
  let trx: Knex.Transaction;
  let schema: SchemaChanges;

  const apply = async (changes: SchemaChange[], confirmDataLoss = false) =>
    schema.apply(await schema.plan(changes), { confirmDataLoss });

  const columnsOf = async (table: string) => {
    const definition = await adapterFor(trx).loadTable(table);
    return definition?.definition.columns.map((c) => c.name);
  };

  const tableExists = async (table: string) =>
    trx.schema.withSchema('schema_changes_test').hasTable(table);

  beforeAll(() => {
    db = knex({ client: 'pg', connection: url ?? '' });
  });

  beforeEach(async () => {
    trx = await db.transaction();
    await trx.raw('create schema schema_changes_test');
    await trx.raw('set local search_path to schema_changes_test');
    await migrate(trx);
    schema = createSchemaChanges(adapterFor(trx));
  });

  afterEach(async () => {
    await trx.rollback();
  });

  afterAll(async () => {
    await db.destroy();
  });

  it('U1: creates related tables, each with a numbered id', async () => {
    await apply(shop);
    await expect(columnsOf('order_item')).resolves.toEqual(['id', 'order_id', 'product_id']);
    await trx('order_item').insert({ order_id: 1, product_id: 2 });
    await expect(trx('order_item').select('id')).resolves.toEqual([{ id: 1 }]);
  });

  it('U2: renames a column and a table, and the data stays', async () => {
    await apply(shop);
    await trx('product').insert({ title: 'tea' });
    await apply([
      { kind: 'rename_column', table: 'product', column: 'title', to: 'name' },
      { kind: 'rename_table', table: 'product', to: 'item' },
    ]);
    await expect(trx('item').select('name')).resolves.toEqual([{ name: 'tea' }]);
    await expect(columnsOf('item')).resolves.toEqual(['id', 'name']);
    await expect(columnsOf('product')).resolves.toBeUndefined();
    // The old name is free again.
    await apply([{ kind: 'create_table', table: 'product', columns: [] }]);
  });

  it('U3: shows how many records lose a value, and needs confirmation', async () => {
    await apply(shop);
    await trx('product').insert([{ title: 'tea' }, { title: null }, { title: 'cup' }]);
    const drop: SchemaChange[] = [{ kind: 'delete_column', table: 'product', column: 'title' }];
    const plan = await schema.plan(drop);
    expect(plan).toMatchObject({ destructive: true, steps: [{ lost: 2 }] });
    await expect(schema.apply(plan)).rejects.toThrow('confirm');
    await expect(columnsOf('product')).resolves.toEqual(['id', 'title']);
    await schema.apply(plan, { confirmDataLoss: true });
    await expect(columnsOf('product')).resolves.toEqual(['id']);
  });

  it('deletes a table and its records', async () => {
    await apply(shop);
    await trx('product').insert({ title: 'tea' });
    const plan = await schema.plan([{ kind: 'delete_table', table: 'product' }]);
    expect(plan.steps).toMatchObject([{ destructive: true, lost: 1 }]);
    await schema.apply(plan, { confirmDataLoss: true });
    await expect(tableExists('product')).resolves.toBe(false);
    await expect(trx('sys_tables').where({ name: 'product' })).resolves.toEqual([]);
  });

  it('adds columns of every type with their defaults', async () => {
    await apply(shop);
    await trx('product').insert({ title: 'tea' });
    const added: Omit<ColumnSpec, 'nullable'>[] = [
      { name: 'note', type: 'text', default: "it's ? fine" },
      { name: 'stock', type: 'integer', default: 3 },
      { name: 'sold', type: 'bigint', default: 4 },
      { name: 'price', type: 'decimal', precision: 10, scale: 2, default: 1.5 },
      { name: 'active', type: 'boolean', default: true },
      { name: 'since', type: 'date', default: '2026-01-02' },
      { name: 'seen', type: 'datetime', default: '2026-01-02T03:04:05Z' },
      { name: 'code', type: 'uuid', default: '123e4567-e89b-42d3-a456-426614174000' },
      { name: 'extra', type: 'json', default: { a: [1, '?'] } },
    ];
    await apply(
      added.map((c): SchemaChange => ({
        kind: 'add_column',
        table: 'product',
        column: { ...c, nullable: false },
      })),
    );
    await expect(
      trx('product').first('note', 'stock', 'sold', 'price', 'active', 'extra'),
    ).resolves.toEqual({
      note: "it's ? fine",
      stock: 3,
      sold: '4',
      price: '1.50',
      active: true,
      extra: { a: [1, '?'] },
    });
    const loaded = await adapterFor(trx).loadTable('product');
    expect(loaded?.definition.columns.map((c) => c.default)).toEqual([
      null,
      null,
      ...added.map((c) => c.default),
    ]);
  });

  it.each<[string, SchemaChange, string]>([
    ['a system table', { kind: 'delete_table', table: 'sys_tables' }, 'system'],
    ['a system name', { kind: 'create_table', table: 'sys_x', columns: [] }, 'reserved'],
    ['an unsafe name', { kind: 'create_table', table: 'a b', columns: [] }, 'name'],
    ['a name in use', { kind: 'create_table', table: 'product', columns: [] }, 'exists'],
    ['a missing table', { kind: 'delete_table', table: 'nope' }, 'no table'],
    ['the id column', { kind: 'delete_column', table: 'product', column: 'id' }, 'id'],
    [
      'a default of the wrong type',
      {
        kind: 'add_column',
        table: 'product',
        column: { name: 'n', type: 'integer', nullable: true, default: 'x' },
      },
      'default',
    ],
    [
      'a required column without a default on a table with records',
      {
        kind: 'add_column',
        table: 'product',
        column: { name: 'n', type: 'integer', nullable: false },
      },
      'default',
    ],
  ])('refuses %s', async (_case, change, message) => {
    await apply(shop);
    await trx('product').insert({ title: 'tea' });
    await expect(schema.plan([change])).rejects.toThrow(message);
  });

  it('leaves nothing half done when a step fails, and records the failure', async () => {
    await apply(shop);
    // PostgreSQL itself owns the column name "xmin".
    await expect(
      apply([
        { kind: 'add_column', table: 'product', column: column('colour') },
        { kind: 'add_column', table: 'product', column: column('xmin') },
      ]),
    ).rejects.toThrow('name');
    await expect(columnsOf('product')).resolves.toEqual(['id', 'title']);
    await expect(
      trx.schema.withSchema('schema_changes_test').hasColumn('product', 'colour'),
    ).resolves.toBe(false);
    await expect(trx('sys_schema_changes').orderBy('id', 'desc').first('status')).resolves.toEqual({
      status: 'failed',
    });
    const steps: unknown[] = await trx('sys_schema_change_steps')
      .select('status')
      .orderBy('id', 'desc')
      .limit(2);
    expect(steps).toEqual([{ status: 'failed' }, { status: 'planned' }]);
  });

  it('refuses a plan made before another change', async () => {
    const early = await schema.plan(shop);
    await apply([{ kind: 'create_table', table: 'other', columns: [] }]);
    await expect(schema.apply(early)).rejects.toThrow('changed');
  });

  it('refuses a change while another one holds the lock', async () => {
    await apply(shop);
    const other = createPostgresAdapter(url ?? '');
    try {
      await expect(other.changeSchema(() => Promise.resolve())).rejects.toThrow('another');
    } finally {
      await other.close();
    }
  });
});
