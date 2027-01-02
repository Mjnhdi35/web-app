import { once } from 'node:events';
import type { Server } from 'node:http';
import { createSandbox } from '@web-app/adapter-postgres/testing';
import { AdapterError } from '@web-app/model';
import type { Adapter } from '@web-app/database';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../http/app.ts';
import { addApiRoutes } from './api.ts';
import { createServices } from '../services.ts';

const url = process.env['DATABASE_URL'];
const adminToken = 'test-token-that-is-long-enough-0123';

const column = (name: string, type: string, extra: object = {}) => ({
  name,
  type,
  is_nullable: true,
  ...extra,
});
const relation = (column: string, target: string, name: string, extra: object = {}) => ({
  kind: 'add_relation',
  table: 'order_item',
  column,
  target,
  name,
  ...extra,
});

// U1: the shop of the requirements.
const shop = [
  { kind: 'create_table', table: 'product', columns: [column('title', 'string')] },
  {
    kind: 'create_table',
    table: 'order',
    columns: [column('status', 'string'), column('total', 'integer')],
  },
  {
    kind: 'create_table',
    table: 'order_item',
    columns: [column('order_id', 'integer'), column('product_id', 'integer')],
  },
  relation('order_id', 'order', 'order', { reverseName: 'items', onDelete: 'cascade' }),
  relation('product_id', 'product', 'product'),
];

// Needs a real PostgreSQL.
describe.skipIf(url === undefined)('data API', () => {
  let server: Server;
  let base: string;
  let discard: () => Promise<void>;
  let adapter: Adapter;

  beforeEach(async () => {
    const sandbox = await createSandbox(url ?? '');
    discard = sandbox.discard;
    adapter = sandbox.adapter;
    const services = createServices(sandbox.adapter);
    const app = createApp({ adminToken, log: () => undefined }, addApiRoutes(services));
    server = app.listen(0);
    await once(server, 'listening');
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('no TCP address');
    base = `http://127.0.0.1:${String(address.port)}`;
    await change(shop);
  });

  afterEach(async () => {
    server.close();
    await discard();
  });

  async function call(method: string, path: string, body?: unknown) {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const answer: unknown = await response.json();
    return { status: response.status, answer };
  }

  async function change(changes: unknown[]) {
    const plan = await call('POST', '/system/schema/plan', { changes });
    if (plan.status !== 200) return plan;
    return call('POST', '/system/schema/apply', { plan: plan.answer, confirmDataLoss: true });
  }

  const create = (table: string, records: unknown[]) =>
    call('POST', `/system/data/${table}`, { records });
  const list = (table: string, query: object = {}) =>
    call('POST', `/system/data/${table}/query`, query);

  it('answers 500 and logs when the database fails a write', async () => {
    const failure = new AdapterError('other', 'the database refused the operation (code 53100)');
    const fail = () => Promise.reject(failure);
    const app = createApp(
      { adminToken, log: () => undefined },
      addApiRoutes(
        createServices({
          ...adapter,
          writeRecords: (work) =>
            work({
              insert: fail,
              insertMany: fail,
              update: fail,
              delete: fail,
              matching: fail,
              holdFirst: fail,
              raiseRevision: fail,
            }),
        }),
      ),
    );
    const broken = app.listen(0);
    await once(broken, 'listening');
    const address = broken.address();
    if (address === null || typeof address === 'string') throw new Error('no TCP address');
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const statusOf = async (method: string, path: string, body?: unknown) => {
      const response = await fetch(`http://127.0.0.1:${String(address.port)}${path}`, {
        method,
        headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return response.status;
    };

    await expect(
      statusOf('POST', '/system/data/product', { records: [{ title: 'tea' }] }),
    ).resolves.toBe(500);
    await expect(statusOf('PATCH', '/system/data/product/1', { title: 'cup' })).resolves.toBe(500);
    await expect(statusOf('DELETE', '/system/data/product/1')).resolves.toBe(500);
    expect(logged.mock.calls).toEqual([[failure], [failure], [failure]]);

    logged.mockRestore();
    broken.close();
  });

  it('U9 and U10: saves an order with its items, or nothing, and lists it', async () => {
    await expect(create('product', [{ title: 'tea' }])).resolves.toEqual({
      status: 201,
      answer: { ids: [1] },
    });
    await create('order', [{ status: 'paid', total: 50, items: [{ product_id: 1 }] }]);
    await expect(
      create('order', [{ status: 'paid', items: [{ product_id: 1 }, { product_id: 'x' }] }]),
    ).resolves.toMatchObject({
      status: 400,
      answer: { error: { fields: [{ path: '0.items.1.product_id' }] } },
    });

    await expect(
      list('order', {
        filter: { column: 'total', op: 'gt', value: 20 },
        include: { items: { include: { product: {} } } },
      }),
    ).resolves.toMatchObject({
      status: 200,
      answer: { data: [{ id: 1, items: [{ product: { title: 'tea' } }] }] },
    });
  });

  it('reads, changes and deletes records', async () => {
    await create('product', [{ title: 'tea' }, { title: 'cup' }]);
    await expect(call('GET', '/system/data/product?limit=1&offset=1')).resolves.toEqual({
      status: 200,
      answer: { data: [{ id: 2, title: 'cup' }] },
    });
    await expect(
      call('PATCH', '/system/data/product', { ids: [1], values: { title: 'green tea' } }),
    ).resolves.toEqual({ status: 200, answer: { ids: [1] } });
    await expect(call('GET', '/system/data/product/1')).resolves.toEqual({
      status: 200,
      answer: { id: 1, title: 'green tea' },
    });
    await expect(
      call('DELETE', '/system/data/product', { filter: { column: 'id', op: 'eq', value: 2 } }),
    ).resolves.toEqual({ status: 200, answer: { ids: [2] } });
    await expect(call('GET', '/system/data/product/2')).resolves.toMatchObject({ status: 404 });
  });

  it('gives the total with a page when asked', async () => {
    await create('product', [{ title: 'tea' }, { title: 'cup' }]);
    await expect(call('GET', '/system/data/product?limit=1&total=true')).resolves.toEqual({
      status: 200,
      answer: { data: [{ id: 1, title: 'tea' }], total: 2 },
    });
    await expect(call('GET', '/system/data/product?limit=1&total=false')).resolves.toEqual({
      status: 200,
      answer: { data: [{ id: 1, title: 'tea' }] },
    });
    const filter = { column: 'title', op: 'contains', value: 'EA' };
    await expect(list('product', { filter, total: true })).resolves.toEqual({
      status: 200,
      answer: { data: [{ id: 1, title: 'tea' }], total: 1 },
    });
    await expect(call('GET', '/system/data/product?total=1')).resolves.toMatchObject({
      status: 400,
    });
    await expect(list('product', { total: 'true' })).resolves.toMatchObject({ status: 400 });
  });

  it('does not choose records to delete by matching text', async () => {
    await create('product', [{ title: 'tea' }]);
    const filter = { column: 'title', op: 'contains', value: 't' };
    await expect(call('DELETE', '/system/data/product', { filter })).resolves.toMatchObject({
      status: 400,
    });
    await expect(call('GET', '/system/data/product/1')).resolves.toMatchObject({ status: 200 });
  });

  it('U2 and U3: keeps data through a rename and counts what a delete loses', async () => {
    await create('product', [{ title: 'tea' }]);
    await change([{ kind: 'rename_column', table: 'product', column: 'title', to: 'name' }]);
    // The same instance sees its own change at once.
    await expect(call('GET', '/system/data/product/1')).resolves.toMatchObject({
      answer: { name: 'tea' },
    });
    await expect(
      call('POST', '/system/schema/plan', {
        changes: [{ kind: 'delete_column', table: 'product', column: 'name' }],
      }),
    ).resolves.toMatchObject({ answer: { destructive: true, steps: [{ lost: 1 }] } });
  });

  it('U4 and U5: refuses rules that the records break', async () => {
    await create('product', [{ title: null }, { title: 'tea' }]);
    const alter = { kind: 'alter_column', table: 'product', column: 'title' };
    await expect(change([{ ...alter, is_nullable: false }])).resolves.toMatchObject({
      status: 400,
    });
    await expect(change([{ ...alter, type: 'integer' }])).resolves.toMatchObject({ status: 400 });
  });

  it('U11: does not delete a product that an order refers to', async () => {
    await create('product', [{ title: 'tea' }]);
    await create('order', [{ items: [{ product_id: 1 }] }]);
    await expect(call('DELETE', '/system/data/product', { ids: [1] })).resolves.toMatchObject({
      status: 400,
    });
    await expect(call('GET', '/system/data/product/1')).resolves.toMatchObject({ status: 200 });
  });

  it('reads the system tables, which describe themselves too', async () => {
    const tables = await call('GET', '/system/data/sys_tables');
    expect(tables.status).toBe(200);
    const listed = JSON.stringify(tables.answer);
    expect(listed).toContain('"name":"sys_tables"');
    expect(listed).toContain('"name":"product"');
    await expect(list('sys_fields', { limit: 1 })).resolves.toMatchObject({ status: 200 });
    for (const name of [
      'sys_fields',
      'sys_relations',
      'sys_many_to_many',
      'sys_indexes',
      'sys_index_fields',
      'sys_checks',
      'sys_schema_changes',
      'sys_schema_change_steps',
    ]) {
      await expect(call('GET', `/system/data/${name}`)).resolves.toMatchObject({ status: 200 });
    }
  });

  it('gives a table made at run time the REST methods at once', async () => {
    await expect(call('GET', '/system/data/note')).resolves.toMatchObject({ status: 404 });
    await change([{ kind: 'create_table', table: 'note', columns: [column('body', 'string')] }]);

    await expect(create('note', [{ body: 'a' }])).resolves.toMatchObject({ status: 201 });
    await expect(call('PATCH', '/system/data/note/1', { body: 'b' })).resolves.toEqual({
      status: 200,
      answer: { id: 1, body: 'b' },
    });
    await expect(call('GET', '/system/data/note/1')).resolves.toMatchObject({
      answer: { body: 'b' },
    });
    await expect(call('DELETE', '/system/data/note/1')).resolves.toEqual({
      status: 200,
      answer: { ids: [1] },
    });
    for (const method of ['GET', 'DELETE']) {
      await expect(call(method, '/system/data/note/1')).resolves.toMatchObject({ status: 404 });
    }
    await expect(call('PATCH', '/system/data/note/1', { body: 'c' })).resolves.toMatchObject({
      status: 404,
    });
  });

  it('filters the system tables like any table', async () => {
    await expect(
      list('sys_fields', {
        fields: ['name'],
        filter: { column: 'name', op: 'eq', value: 'title' },
      }),
    ).resolves.toMatchObject({ status: 200, answer: { data: [{ name: 'title' }] } });
  });

  it.each<[string, string, string, unknown, number]>([
    ['changing a system record', 'PATCH', '/system/data/sys_tables', { ids: [1], values: {} }, 400],
    ['deleting a system record', 'DELETE', '/system/data/sys_tables', { ids: [1] }, 400],
    [
      'writing a system table',
      'POST',
      '/system/data/sys_tables',
      { records: [{ name: 'x' }] },
      400,
    ],
    ['a missing table', 'GET', '/system/data/nope', undefined, 404],
    ['a delete of everything', 'DELETE', '/system/data/product', {}, 400],
    ['a body without records', 'POST', '/system/data/product', [{ title: 'x' }], 400],
    ['changing a system record by id', 'PATCH', '/system/data/sys_tables/1', { name: 'x' }, 400],
    ['deleting a system record by id', 'DELETE', '/system/data/sys_tables/1', undefined, 400],
    ['an id that is no number', 'GET', '/system/data/product/abc', undefined, 400],
  ])('refuses %s', async (_case, method, path, body, status) => {
    const refused = await call(method, path, body);
    expect(refused.status).toBe(status);
    expect(refused.answer).toHaveProperty('error.message');
  });

  const plan = (changes: unknown[]) => call('POST', '/system/schema/plan', { changes });
  const refusal = (status: number, message: string) => {
    const text: unknown = expect.stringContaining(message);
    return { status, answer: { error: { message: text } } };
  };

  it('refuses at the plan a new type that a check of the column cannot follow', async () => {
    await change([
      {
        kind: 'add_constraint',
        table: 'order',
        constraint: { kind: 'check', condition: { column: 'total', op: 'gt', value: 0 } },
      },
    ]);
    const retype = (type: string) => ({
      kind: 'alter_column',
      table: 'order',
      column: 'total',
      type,
    });

    await expect(plan([retype('string')])).resolves.toMatchObject(
      refusal(400, 'order.total: a check uses the column'),
    );
    await expect(change([retype('bigint')])).resolves.toMatchObject({ status: 200 });
  });

  it('refuses names that PostgreSQL keeps for itself', async () => {
    const table = { kind: 'create_table', table: 'pg_class', columns: [] };
    await expect(plan([table])).resolves.toMatchObject(refusal(400, 'pg_ are reserved'));
    const renamed = { kind: 'rename_table', table: 'product', to: 'pg_type' };
    await expect(plan([renamed])).resolves.toMatchObject(refusal(400, 'pg_ are reserved'));
    for (const name of ['tableoid', 'xmin', 'cmin', 'xmax', 'cmax', 'ctid']) {
      const added = { kind: 'add_column', table: 'product', column: column(name, 'integer') };
      await expect(plan([added])).resolves.toMatchObject(refusal(400, 'reserved'));
    }
    const moved = { kind: 'rename_column', table: 'product', column: 'title', to: 'ctid' };
    await expect(plan([moved])).resolves.toMatchObject(refusal(400, 'reserved'));
  });

  it('takes at most 1000 values in one "in"', async () => {
    const values = (count: number) => ({
      filter: { column: 'total', op: 'in', value: Array.from({ length: count }, (_, i) => i) },
    });

    await expect(list('order', values(1000))).resolves.toMatchObject({ status: 200 });
    await expect(list('order', values(1001))).resolves.toMatchObject({ status: 400 });
    await expect(call('DELETE', '/system/data/order', values(1001))).resolves.toMatchObject({
      status: 400,
    });
  });

  it('refuses a body nested too deep, before anything walks it', async () => {
    let filter: unknown = { column: 'total', op: 'eq', value: 1 };
    for (let level = 0; level < 20_000; level += 1) filter = { not: filter };

    await expect(call('DELETE', '/system/data/order', { filter })).resolves.toMatchObject(
      refusal(400, 'nested too deep'),
    );
  });

  it('filters bigint and decimal by the text it answers with', async () => {
    await change([
      {
        kind: 'create_table',
        table: 'ledger',
        columns: [column('big', 'bigint'), column('amount', 'decimal'), column('data', 'json')],
      },
    ]);
    const big = '9007199254740993';
    await create('ledger', [{ big, amount: '1.10', data: 'x' }]);
    const found = async (name: string, value: unknown) =>
      list('ledger', { fields: ['id'], filter: { column: name, op: 'eq', value } });
    const one = { status: 200, answer: { data: [{ id: 1 }] } };

    await expect(found('big', big)).resolves.toEqual(one);
    await expect(found('amount', '1.10')).resolves.toEqual(one);
    await expect(found('data', '"x"')).resolves.toEqual(one);
    for (const [name, value] of [
      ['big', '1.5'],
      ['big', '9223372036854775808'],
      ['amount', 'much'],
      ['data', 'x'],
    ] as const) {
      await expect(found(name, value)).resolves.toMatchObject(
        refusal(400, `${name}: compared with a value of the wrong type`),
      );
    }
  });

  it('answers 404 for an id beyond the integers', async () => {
    await expect(call('GET', '/system/data/product/3000000000')).resolves.toMatchObject({
      status: 404,
    });
    await expect(call('GET', '/system/schema/changes/3000000000')).resolves.toMatchObject({
      status: 404,
    });
  });

  it('refuses text the database cannot hold, before anything stores it', async () => {
    const zero = 'a\u0000';
    const bad = refusal(400, 'the text holds a character that cannot be stored');
    const check = { kind: 'check', condition: { column: 'status', op: 'ne', value: zero } };
    for (const wanted of [
      { kind: 'describe', table: 'order', description: zero },
      { kind: 'add_column', table: 'order', column: column('note', 'text', { default: zero }) },
      { kind: 'add_constraint', table: 'order', constraint: check },
    ]) {
      await expect(plan([wanted])).resolves.toMatchObject(bad);
    }
    const filter = { column: 'status', op: 'eq', value: zero };
    await expect(list('order', { filter })).resolves.toMatchObject(bad);
    await expect(create('order', [{ status: '\ud800' }])).resolves.toMatchObject(bad);
    await expect(create('order', [{ [zero]: 1 }])).resolves.toMatchObject(bad);
    await expect(call('GET', '/system/data/%00')).resolves.toMatchObject(bad);
    await expect(call('GET', '/system/schema/tables/a%00')).resolves.toMatchObject(bad);
    await expect(create('order', [{ status: '\u{1F600}' }])).resolves.toMatchObject({
      status: 201,
    });
  });

  it('refuses the year 0000, which the database does not have', async () => {
    await change([
      {
        kind: 'create_table',
        table: 'diary',
        columns: [column('day', 'date'), column('at', 'datetime')],
      },
    ]);
    for (const [name, value] of [
      ['day', '0000-01-01'],
      ['at', '0000-01-01T00:00:00Z'],
    ] as const) {
      await expect(create('diary', [{ [name]: value }])).resolves.toMatchObject({
        status: 400,
        answer: { error: { fields: [{ path: `0.${name}` }] } },
      });
      await expect(
        list('diary', { filter: { column: name, op: 'eq', value } }),
      ).resolves.toMatchObject(refusal(400, 'wrong type'));
    }
    const added = column('since', 'date', { default: '0000-01-01' });
    await expect(
      plan([{ kind: 'add_column', table: 'diary', column: added }]),
    ).resolves.toMatchObject(refusal(400, 'the default has the wrong type'));
  });

  it('takes a bigint or decimal default as text, and names a bigint out of range', async () => {
    const big = '9007199254740993';
    await expect(
      change([
        {
          kind: 'create_table',
          table: 'counter',
          columns: [
            column('big', 'bigint', { default: big }),
            column('amount', 'decimal', { default: '1.10' }),
          ],
        },
      ]),
    ).resolves.toMatchObject({ status: 200 });
    await create('counter', [{}]);
    await expect(call('GET', '/system/data/counter/1')).resolves.toMatchObject({
      answer: { big, amount: '1.10' },
    });
    await expect(create('counter', [{ big: '9223372036854775808' }])).resolves.toMatchObject({
      status: 400,
      answer: { error: { fields: [{ path: '0.big' }] } },
    });
  });
});
