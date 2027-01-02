import type { Row } from '@web-app/model';
import { createDefinitionCache } from '@web-app/metadata';
import { AccessCheck, administrator } from '@web-app/access';
import { RecordService } from '@web-app/records';
import { ChangeService, type SchemaChange } from '@web-app/schema-change';
import knex, { type Knex } from 'knex';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { adapterFor } from '../index.ts';
import { migrate } from '../migrate/migrate.ts';

const url = process.env['DATABASE_URL'];

const relation = (
  table: string,
  column: string,
  target: string,
  name: string,
  reverseName?: string,
): SchemaChange => ({
  kind: 'add_relation',
  table,
  column,
  target,
  name,
  ...(reverseName === undefined ? {} : { reverseName }),
});

const shop: SchemaChange[] = [
  {
    kind: 'create_table',
    table: 'product',
    columns: [{ name: 'title', type: 'string', is_nullable: false }],
  },
  {
    kind: 'create_table',
    table: 'order',
    columns: [
      { name: 'status', type: 'string', is_nullable: false },
      { name: 'total', type: 'decimal', precision: 8, scale: 2, is_nullable: false },
      { name: 'day', type: 'date', is_nullable: false },
      { name: 'placed_at', type: 'datetime', is_nullable: false },
    ],
  },
  {
    kind: 'create_table',
    table: 'order_item',
    columns: [
      { name: 'order_id', type: 'integer', is_nullable: false },
      { name: 'product_id', type: 'integer', is_nullable: false },
    ],
  },
  relation('order_item', 'order_id', 'order', 'order', 'items'),
  relation('order_item', 'product_id', 'product', 'product'),
  {
    kind: 'add_many_to_many',
    table: 'order',
    name: 'products',
    through: 'order_item',
    column: 'order_id',
    targetColumn: 'product_id',
    reverseName: 'orders',
  },
];

const order = (status: string, total: number, day: number, products: number[]) => ({
  status,
  total,
  day: `2026-01-0${String(day)}`,
  placed_at: `2026-01-0${String(day)}T10:00:00Z`,
  items: products.map((product) => ({ product_id: product })),
});

// Needs a real PostgreSQL. The data is made once, in a transaction that is rolled back.
describe.skipIf(url === undefined)('queries', () => {
  let db: Knex;
  let trx: Knex.Transaction;
  let queries: { find(table: string, query?: unknown): Promise<Row[]> };
  let page: (table: string, query: object) => Promise<{ records: Row[]; total?: number }>;

  beforeAll(async () => {
    db = knex({ client: 'pg', connection: url ?? '' });
    trx = await db.transaction();
    await trx.raw('create schema queries_test');
    await trx.raw('set local search_path to queries_test');
    await migrate(trx);
    const adapter = adapterFor(trx);
    const schema = new ChangeService({ adapter, definitions: createDefinitionCache(adapter) });
    await schema.apply(administrator, await schema.plan(administrator, shop));
    const definitions = createDefinitionCache(adapter);
    const access = new AccessCheck({ adapter, definitions });
    const records = new RecordService({ adapter, definitions, access });
    queries = { find: (table, query) => records.list(administrator, table, query) };
    page = (table, query) => records.page(administrator, table, query);
    const writer = {
      create: (table: string, values: unknown[]) => records.create(administrator, table, values),
    };
    await writer.create('product', [{ title: 'tea' }, { title: 'cup' }, { title: 'pot' }]);
    await writer.create('order', [
      order('paid', 50, 1, [1, 2]),
      order('open', 90, 2, [3]),
      order('paid', 120, 3, [2]),
      order('paid', 10, 4, []),
    ]);
  });

  afterAll(async () => {
    await trx.rollback();
    await db.destroy();
  });

  it('returns the first so many related records of each record', async () => {
    const found = await queries.find('order', { include: { items: { limit: 1, fields: ['id'] } } });
    const all = await queries.find('order', { include: { items: { fields: ['id'] } } });
    expect(all).not.toEqual(found);
    expect(found).toEqual(
      all.map((one) => ({
        ...one,
        items: Array.isArray(one['items']) ? one['items'].slice(0, 1) : [],
      })),
    );
    await expect(queries.find('order_item', { include: { order: { limit: 1 } } })).rejects.toThrow(
      'a limit is for a relation to many',
    );
  });

  it('U9: lists paid orders over an amount, newest first, with their items', async () => {
    const result = await queries.find('order', {
      fields: ['total'],
      filter: {
        and: [
          { column: 'status', op: 'eq', value: 'paid' },
          { column: 'total', op: 'gt', value: 20 },
        ],
      },
      sort: [{ field: 'placed_at', descending: true }],
      include: { items: { include: { product: { fields: ['title'] } } } },
    });
    expect(result).toEqual([
      {
        id: 3,
        total: '120.00',
        items: [{ id: 4, order_id: 3, product_id: 2, product: { id: 2, title: 'cup' } }],
      },
      {
        id: 1,
        total: '50.00',
        items: [
          { id: 1, order_id: 1, product_id: 1, product: { id: 1, title: 'tea' } },
          { id: 2, order_id: 1, product_id: 2, product: { id: 2, title: 'cup' } },
        ],
      },
    ]);
  });

  it('gives dates and times as text, without moving the day', async () => {
    await expect(
      queries.find('order', { fields: ['day', 'placed_at'], limit: 1 }),
    ).resolves.toEqual([{ id: 1, day: '2026-01-01', placed_at: '2026-01-01T10:00:00.000Z' }]);
  });

  it('pages through records in a stable order', async () => {
    const page = (offset: number) =>
      queries.find('order', { fields: [], sort: [{ field: 'status' }], limit: 2, offset });
    await expect(page(0)).resolves.toEqual([{ id: 2 }, { id: 1 }]);
    await expect(page(2)).resolves.toEqual([{ id: 3 }, { id: 4 }]);
  });

  it('filters on related records in every kind of relation', async () => {
    const ids = async (table: string, filter: object) =>
      (await queries.find(table, { fields: [], filter })).map((record) => record['id']);
    const cup = { column: 'title', op: 'eq', value: 'cup' };
    await expect(ids('order', { related: 'products', where: cup })).resolves.toEqual([1, 3]);
    await expect(ids('order', { not: { related: 'items' } })).resolves.toEqual([4]);
    await expect(
      ids('order_item', { related: 'order', where: { column: 'status', op: 'eq', value: 'open' } }),
    ).resolves.toEqual([3]);
    await expect(
      ids('product', {
        or: [
          { related: 'orders', where: { column: 'total', op: 'gte', value: 100 } },
          { column: 'title', op: 'eq', value: 'tea' },
        ],
      }),
    ).resolves.toEqual([1, 2]);
  });

  it('loads a many-to-many relation', async () => {
    const [first] = await queries.find('product', {
      filter: { column: 'id', op: 'eq', value: 2 },
      include: { orders: { fields: ['status'] } },
    });
    expect(first?.['orders']).toEqual([
      { id: 1, status: 'paid' },
      { id: 3, status: 'paid' },
    ]);
  });

  it('gives every record its own related records when they share some', async () => {
    const products = await queries.find('product', {
      fields: [],
      include: { orders: { fields: [] } },
    });
    expect(products).toEqual([
      { id: 1, orders: [{ id: 1 }] },
      { id: 2, orders: [{ id: 1 }, { id: 3 }] },
      { id: 3, orders: [{ id: 2 }] },
    ]);
  });

  it('treats a value as a value', async () => {
    await expect(
      queries.find('product', {
        filter: { column: 'title', op: 'eq', value: "tea' or '1'='1" },
      }),
    ).resolves.toEqual([]);
  });

  it.each<[string, string, number[]]>([
    ['contains', 'U', [2]],
    ['starts_with', 'T', [1]],
    ['ends_with', 'P', [2]],
    ['contains', '%', []],
    ['contains', '_', []],
    ['contains', '\\', []],
  ])('matches text that %s "%s", ignoring case and wildcards', async (op, value, expected) => {
    const found = await queries.find('product', {
      fields: [],
      filter: { column: 'title', op, value },
    });
    expect(found.map((record) => record['id'])).toEqual(expected);
  });

  it('counts the matching records of every page, when asked', async () => {
    const filter = { column: 'status', op: 'eq', value: 'paid' };
    await expect(page('order', { fields: [], filter, limit: 1, total: true })).resolves.toEqual({
      records: [{ id: 1 }],
      total: 3,
    });
    await expect(page('order', { fields: [], filter, offset: 10, total: true })).resolves.toEqual({
      records: [],
      total: 3,
    });
    await expect(page('order', { fields: [], limit: 1 })).resolves.toEqual({
      records: [{ id: 1 }],
    });
  });

  const leaf = { column: 'id', op: 'gt', value: 0 };
  it.each<[string, string, object, string]>([
    ['an unknown table', 'nope', {}, 'no table'],
    ['an unknown field', 'order', { fields: ['colour'] }, 'colour'],
    ['an unknown sort field', 'order', { sort: [{ field: 'id; drop' }] }, 'id; drop'],
    ['an unknown relation', 'order', { include: { colour: {} } }, 'colour'],
    ['a page over 1000', 'order', { limit: 1001 }, 'limit'],
    ['51 conditions', 'order', { filter: { and: Array(51).fill(leaf) } }, '50'],
    [
      'relations deeper than 3',
      'order',
      {
        include: {
          items: { include: { order: { include: { items: { include: { order: {} } } } } } },
        },
      },
      'deep',
    ],
    [
      'text matching on a number',
      'order',
      { filter: { column: 'total', op: 'contains', value: '1' } },
      'string or text',
    ],
    [
      'an empty text to match',
      'product',
      { filter: { column: 'title', op: 'contains', value: '' } },
      'not valid',
    ],
    ['a value of the wrong type', 'order', { filter: { ...leaf, value: 'x' } }, 'type'],
  ])('refuses %s', async (_case, table, query, message) => {
    await expect(queries.find(table, query)).rejects.toThrow(message);
  });
});
