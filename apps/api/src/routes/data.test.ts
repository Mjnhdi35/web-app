import { once } from 'node:events';
import type { Server } from 'node:http';
import { createSandbox } from '@web-app/adapter-postgres/testing';
import { AdapterError, type Adapter } from '@web-app/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../http/app.ts';
import { addApiRoutes } from './api.ts';
import { createServices } from '../services.ts';

const url = process.env['DATABASE_URL'];
const adminToken = 'test-token-that-is-long-enough-0123';

const column = (name: string, type: string, extra: object = {}) => ({
  name,
  type,
  nullable: true,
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
    const plan = await call('POST', '/schema/plan', { changes });
    if (plan.status !== 200) return plan;
    return call('POST', '/schema/apply', { plan: plan.answer, confirmDataLoss: true });
  }

  const create = (table: string, records: unknown[]) => call('POST', `/data/${table}`, { records });
  const list = (table: string, query: object = {}) => call('POST', `/data/${table}/query`, query);

  it('answers 500 and logs when the database fails a write', async () => {
    const failure = new AdapterError('other', 'the database refused the operation (code 53100)');
    const fail = () => Promise.reject(failure);
    const app = createApp(
      { adminToken, log: () => undefined },
      addApiRoutes(
        createServices({
          ...adapter,
          writeRecords: (work) =>
            work({ insert: fail, update: fail, delete: fail, matching: fail }),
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

    await expect(statusOf('POST', '/data/product', { records: [{ title: 'tea' }] })).resolves.toBe(
      500,
    );
    await expect(statusOf('PATCH', '/data/product/1', { title: 'cup' })).resolves.toBe(500);
    await expect(statusOf('DELETE', '/data/product/1')).resolves.toBe(500);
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
    await expect(call('GET', '/data/product?limit=1&offset=1')).resolves.toEqual({
      status: 200,
      answer: { data: [{ id: 2, title: 'cup' }] },
    });
    await expect(
      call('PATCH', '/data/product', { ids: [1], values: { title: 'green tea' } }),
    ).resolves.toEqual({ status: 200, answer: { ids: [1] } });
    await expect(call('GET', '/data/product/1')).resolves.toEqual({
      status: 200,
      answer: { id: 1, title: 'green tea' },
    });
    await expect(
      call('DELETE', '/data/product', { filter: { column: 'id', op: 'eq', value: 2 } }),
    ).resolves.toEqual({ status: 200, answer: { ids: [2] } });
    await expect(call('GET', '/data/product/2')).resolves.toMatchObject({ status: 404 });
  });

  it('U2 and U3: keeps data through a rename and counts what a delete loses', async () => {
    await create('product', [{ title: 'tea' }]);
    await change([{ kind: 'rename_column', table: 'product', column: 'title', to: 'name' }]);
    // The same instance sees its own change at once.
    await expect(call('GET', '/data/product/1')).resolves.toMatchObject({
      answer: { name: 'tea' },
    });
    await expect(
      call('POST', '/schema/plan', {
        changes: [{ kind: 'delete_column', table: 'product', column: 'name' }],
      }),
    ).resolves.toMatchObject({ answer: { destructive: true, steps: [{ lost: 1 }] } });
  });

  it('U4 and U5: refuses rules that the records break', async () => {
    await create('product', [{ title: null }, { title: 'tea' }]);
    const alter = { kind: 'alter_column', table: 'product', column: 'title' };
    await expect(change([{ ...alter, nullable: false }])).resolves.toMatchObject({ status: 400 });
    await expect(change([{ ...alter, type: 'integer' }])).resolves.toMatchObject({ status: 400 });
  });

  it('U11: does not delete a product that an order refers to', async () => {
    await create('product', [{ title: 'tea' }]);
    await create('order', [{ items: [{ product_id: 1 }] }]);
    await expect(call('DELETE', '/data/product', { ids: [1] })).resolves.toMatchObject({
      status: 400,
    });
    await expect(call('GET', '/data/product/1')).resolves.toMatchObject({ status: 200 });
  });

  it('reads the system tables, which describe themselves too', async () => {
    const tables = await call('GET', '/data/sys_tables');
    expect(tables.status).toBe(200);
    const listed = JSON.stringify(tables.answer);
    expect(listed).toContain('"name":"sys_tables"');
    expect(listed).toContain('"name":"product"');
    await expect(list('sys_columns', { limit: 1 })).resolves.toMatchObject({ status: 200 });
    for (const name of [
      'sys_columns',
      'sys_constraints',
      'sys_constraint_columns',
      'sys_relations',
      'sys_indexes',
      'sys_index_columns',
      'sys_schema_state',
      'sys_schema_changes',
      'sys_schema_change_steps',
    ]) {
      await expect(call('GET', `/data/${name}`)).resolves.toMatchObject({ status: 200 });
    }
  });

  it('gives a table made at run time the REST methods at once', async () => {
    await expect(call('GET', '/data/note')).resolves.toMatchObject({ status: 404 });
    await change([{ kind: 'create_table', table: 'note', columns: [column('body', 'string')] }]);

    await expect(create('note', [{ body: 'a' }])).resolves.toMatchObject({ status: 201 });
    await expect(call('PATCH', '/data/note/1', { body: 'b' })).resolves.toEqual({
      status: 200,
      answer: { id: 1, body: 'b' },
    });
    await expect(call('GET', '/data/note/1')).resolves.toMatchObject({ answer: { body: 'b' } });
    await expect(call('DELETE', '/data/note/1')).resolves.toEqual({
      status: 200,
      answer: { ids: [1] },
    });
    for (const method of ['GET', 'DELETE']) {
      await expect(call(method, '/data/note/1')).resolves.toMatchObject({ status: 404 });
    }
    await expect(call('PATCH', '/data/note/1', { body: 'c' })).resolves.toMatchObject({
      status: 404,
    });
  });

  it('filters the system tables like any table', async () => {
    await expect(
      list('sys_columns', {
        fields: ['name'],
        filter: { column: 'name', op: 'eq', value: 'title' },
      }),
    ).resolves.toMatchObject({ status: 200, answer: { data: [{ name: 'title' }] } });
  });

  it.each<[string, string, string, unknown, number]>([
    ['changing a system record', 'PATCH', '/data/sys_tables', { ids: [1], values: {} }, 400],
    ['deleting a system record', 'DELETE', '/data/sys_tables', { ids: [1] }, 400],
    ['writing a system table', 'POST', '/data/sys_tables', { records: [{ name: 'x' }] }, 400],
    ['a missing table', 'GET', '/data/nope', undefined, 404],
    ['a delete of everything', 'DELETE', '/data/product', {}, 400],
    ['a body without records', 'POST', '/data/product', [{ title: 'x' }], 400],
    ['changing a system record by id', 'PATCH', '/data/sys_tables/1', { name: 'x' }, 400],
    ['deleting a system record by id', 'DELETE', '/data/sys_tables/1', undefined, 400],
    ['an id that is no number', 'GET', '/data/product/abc', undefined, 400],
  ])('refuses %s', async (_case, method, path, body, status) => {
    const refused = await call(method, path, body);
    expect(refused.status).toBe(status);
    expect(refused.answer).toHaveProperty('error.message');
  });
});
