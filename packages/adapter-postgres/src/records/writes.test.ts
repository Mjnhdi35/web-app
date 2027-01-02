import { ValidationError } from '@web-app/model';
import type { RecordId } from '@web-app/database';
import { createDefinitionCache } from '@web-app/metadata';
import { AccessCheck, administrator } from '@web-app/access';
import { RecordService, type Target, type WriteHooks } from '@web-app/records';
import { ChangeService, type SchemaChange } from '@web-app/schema-change';
import knex, { type Knex } from 'knex';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { adapterFor } from '../index.ts';
import { migrate } from '../migrate/migrate.ts';

const url = process.env['DATABASE_URL'];

const shop: SchemaChange[] = [
  {
    kind: 'create_table',
    table: 'product',
    columns: [
      { name: 'title', type: 'string', length: 10, is_nullable: false },
      { name: 'price', type: 'decimal', precision: 8, scale: 2, is_nullable: true },
      { name: 'tags', type: 'json', is_nullable: true },
    ],
  },
  {
    kind: 'create_table',
    table: 'order',
    columns: [{ name: 'status', type: 'string', is_nullable: false, default: 'new' }],
  },
  {
    kind: 'create_table',
    table: 'order_item',
    columns: [
      { name: 'order_id', type: 'integer', is_nullable: false },
      { name: 'product_id', type: 'integer', is_nullable: false },
      { name: 'quantity', type: 'integer', is_nullable: false },
    ],
  },
  {
    kind: 'add_relation',
    table: 'order_item',
    column: 'order_id',
    target: 'order',
    name: 'order',
    reverseName: 'items',
    onDelete: 'cascade',
  },
  {
    kind: 'add_relation',
    table: 'order_item',
    column: 'product_id',
    target: 'product',
    name: 'product',
  },
  {
    kind: 'add_constraint',
    table: 'order_item',
    constraint: { kind: 'check', condition: { column: 'quantity', op: 'gt', value: 0 } },
  },
];

// Needs a real PostgreSQL. Each test runs in a transaction that is rolled back.
describe.skipIf(url === undefined)('writes', () => {
  let db: Knex;
  let trx: Knex.Transaction;

  /** The record service as the administrator uses it. */
  const writerWith = (hooks?: WriteHooks) => {
    const adapter = adapterFor(trx);
    const definitions = createDefinitionCache(adapter, { checkEveryMs: 0 });
    const records = new RecordService({
      adapter,
      definitions,
      access: new AccessCheck({ adapter, definitions }),
      ...(hooks === undefined ? {} : { hooks }),
    });
    return {
      create: (table: string, values: readonly unknown[]) =>
        records.create(administrator, table, values),
      update: (table: string, target: Target, values: unknown) =>
        records.update(administrator, table, target, values),
      delete: (table: string, target: Target) => records.delete(administrator, table, target),
    };
  };
  const count = async (table: string) => (await trx(table).select('id')).length;

  beforeAll(() => {
    db = knex({ client: 'pg', connection: url ?? '' });
  });

  beforeEach(async () => {
    trx = await db.transaction();
    await trx.raw('create schema writes_test');
    await trx.raw('set local search_path to writes_test');
    await migrate(trx);
    const adapter = adapterFor(trx);
    const schema = new ChangeService({ adapter, definitions: createDefinitionCache(adapter) });
    await schema.apply(administrator, await schema.plan(administrator, shop));
  });

  afterEach(async () => {
    await trx.rollback();
  });

  afterAll(async () => {
    await db.destroy();
  });

  it('creates records, filling defaults and storing each type', async () => {
    const writer = writerWith();
    await expect(
      writer.create('product', [
        { title: 'tea', price: 2.5, tags: ['a'] },
        { title: 'cup', price: '3.10', tags: 'one' },
      ]),
    ).resolves.toEqual([1, 2]);
    await writer.create('order', [{}]);
    await expect(trx('product').select('price', 'tags').orderBy('id')).resolves.toEqual([
      { price: '2.50', tags: ['a'] },
      { price: '3.10', tags: 'one' },
    ]);
    await expect(trx('order').first('status')).resolves.toEqual({ status: 'new' });
  });

  it('names every bad field and saves nothing', async () => {
    const refused = await writerWith()
      .create('product', [
        { title: 'fine' },
        { title: 'far too long a title', price: 'x', colour: 'red', id: 7 },
        {},
      ])
      .catch((error: unknown) => error);
    if (!(refused instanceof ValidationError)) throw new Error('expected a validation error');
    expect(refused.fields.map((field) => field.path).sort()).toEqual([
      '1.colour',
      '1.id',
      '1.price',
      '1.title',
      '2.title',
    ]);
    await expect(count('product')).resolves.toBe(0);
  });

  it('U10: creates an order with its items, or nothing', async () => {
    const writer = writerWith();
    await writer.create('product', [{ title: 'tea' }]);
    await writer.create('order', [{ items: [{ product_id: 1, quantity: 2 }] }]);
    await expect(trx('order_item').first('order_id', 'quantity')).resolves.toEqual({
      order_id: 1,
      quantity: 2,
    });

    await expect(
      writer.create('order', [
        {
          items: [
            { product_id: 1, quantity: 1 },
            { product_id: 1, quantity: 'two' },
          ],
        },
      ]),
    ).rejects.toMatchObject({ fields: [{ path: '0.items.1.quantity' }] });
    // Only the database can see this one.
    await expect(
      writer.create('order', [{ items: [{ product_id: 99, quantity: 1 }] }]),
    ).rejects.toMatchObject({ fields: [{ path: '0.items.0.product_id' }] });
    await expect(count('order')).resolves.toBe(1);
  });

  it('names the refused record in the middle of a batch and saves nothing', async () => {
    const writer = writerWith();
    await writer.create('product', [{ title: 'tea' }]);
    await writer.create('order', [{}]);
    const item = (quantity: number) => ({ order_id: 1, product_id: 1, quantity });
    await expect(writer.create('order_item', [item(1), item(0), item(2)])).rejects.toMatchObject({
      fields: [{ path: '1.quantity' }],
    });
    await expect(count('order_item')).resolves.toBe(0);
  });

  it('gives each record of a batch its own values and defaults', async () => {
    const writer = writerWith();
    await expect(
      writer.create('order', [{ status: 'paid' }, {}, { status: 'open' }]),
    ).resolves.toEqual([1, 2, 3]);
    await expect(writer.create('order', [{}, {}])).resolves.toEqual([4, 5]);
    await expect(trx('order').pluck('status').orderBy('id')).resolves.toEqual([
      'paid',
      'new',
      'open',
      'new',
      'new',
    ]);
  });

  it('links nested records to the record around them and tells the hooks each id', async () => {
    const made: [string, readonly RecordId[] | undefined][] = [];
    const writer = writerWith({ after: (event) => void made.push([event.table, event.ids]) });
    await writer.create('product', [{ title: 'tea' }]);
    made.length = 0;
    const item = (quantity: number) => ({ product_id: 1, quantity });
    await expect(
      writer.create('order', [{ items: [item(1), item(2)] }, { items: [item(3)] }]),
    ).resolves.toEqual([1, 2]);
    await expect(trx('order_item').select('order_id', 'quantity').orderBy('id')).resolves.toEqual([
      { order_id: 1, quantity: 1 },
      { order_id: 1, quantity: 2 },
      { order_id: 2, quantity: 3 },
    ]);
    // A whole level is inserted before the level nested in it.
    expect(made).toEqual([
      ['order', [1]],
      ['order', [2]],
      ['order_item', [1]],
      ['order_item', [2]],
      ['order_item', [3]],
    ]);
  });

  it('splits a batch that needs more parameters than one statement carries', async () => {
    const adapter = adapterFor(trx);
    const loaded = await adapter.loadTable('order');
    if (loaded === undefined) throw new Error('no order table');
    const rows = Array.from({ length: 70_000 }, () => ({ status: 'paid' }));
    const ids = await adapter.writeRecords((writer) => writer.insertMany(loaded, rows));
    expect([ids.length, ids[0], ids.at(-1)]).toEqual([70_000, 1, 70_000]);
  });

  it('turns a broken rule of the database into the fields it covers', async () => {
    const writer = writerWith();
    await writer.create('product', [{ title: 'tea' }]);
    await expect(
      writer.create('order', [{ items: [{ product_id: 1, quantity: 0 }] }]),
    ).rejects.toMatchObject({ fields: [{ path: '0.items.0.quantity' }] });
  });

  it('updates and deletes by ids or by a filter', async () => {
    const writer = writerWith();
    await writer.create('product', [{ title: 'tea' }, { title: 'cup' }, { title: 'pot' }]);
    await expect(writer.update('product', { ids: [1, 2] }, { price: 1 })).resolves.toEqual([1, 2]);
    await expect(
      writer.delete('product', { filter: { column: 'price', op: 'is_null', value: true } }),
    ).resolves.toEqual([3]);
    await expect(
      writer.delete('product', { filter: { column: 'title', op: 'eq', value: "x' or 1=1" } }),
    ).resolves.toEqual([]);
    await expect(count('product')).resolves.toBe(2);
  });

  it.each([
    ['no target', {}],
    ['an empty list of ids', { ids: [] }],
    ['an empty filter', { filter: { and: [] } }],
  ])('refuses a delete with %s', async (_case, target) => {
    const writer = writerWith();
    await writer.create('product', [{ title: 'tea' }]);
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- what a caller might send
    await expect(writer.delete('product', target as { ids: number[] })).rejects.toThrow();
    await expect(count('product')).resolves.toBe(1);
  });

  it('takes 50 filter conditions in an update or a delete, and refuses 51', async () => {
    const writer = writerWith();
    await writer.create('product', [{ title: 'tea' }]);
    // `not`, `and` and `or` count as conditions, as they do in a query.
    const filter = (conditions: number) => ({
      not: {
        and: [
          {
            or: Array.from({ length: conditions - 3 }, () => ({
              column: 'title',
              op: 'eq' as const,
              value: 'none',
            })),
          },
        ],
      },
    });
    const refusal = { message: 'a filter may hold 50 conditions at most' };

    await expect(
      writer.update('product', { filter: filter(51) }, { price: 1 }),
    ).rejects.toMatchObject(refusal);
    await expect(writer.delete('product', { filter: filter(51) })).rejects.toMatchObject(refusal);
    await expect(writer.update('product', { filter: filter(50) }, { price: 1 })).resolves.toEqual([
      1,
    ]);
    await expect(writer.delete('product', { filter: filter(50) })).resolves.toEqual([1]);
  });

  it('refuses system tables', async () => {
    await expect(writerWith().create('sys_tables', [{ name: 'x' }])).rejects.toThrow('system');
  });

  it('U11: does not delete a product that an order refers to', async () => {
    const writer = writerWith();
    await writer.create('product', [{ title: 'tea' }]);
    await writer.create('order', [{ items: [{ product_id: 1, quantity: 1 }] }]);
    await expect(writer.delete('product', { ids: [1] })).rejects.toThrow('referred');
    await writer.delete('order', { ids: [1] });
    await expect(count('order_item')).resolves.toBe(0);
  });

  it('lets a hook change values, or stop the whole write', async () => {
    const seen: string[] = [];
    const writer = writerWith({
      before: ({ table, values }) =>
        table === 'product'
          ? { ...values, title: String(values?.['title']).toUpperCase() }
          : values,
      after: ({ table, action }) => {
        seen.push(`${action} ${table}`);
        if (table === 'order_item') throw new Error('no items today');
      },
    });
    await writer.create('product', [{ title: 'tea' }]);
    await expect(trx('product').first('title')).resolves.toEqual({ title: 'TEA' });
    await expect(
      writer.create('order', [{ items: [{ product_id: 1, quantity: 1 }] }]),
    ).rejects.toThrow('no items today');
    await expect(count('order')).resolves.toBe(0);
    expect(seen).toEqual(['create product', 'create order', 'create order_item']);
  });
});
