import { once } from 'node:events';
import type { Server } from 'node:http';
import { createSandbox } from '@web-app/adapter-postgres/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../http/app.ts';
import { addApiRoutes } from './api.ts';
import { createServices } from '../services.ts';

const url = process.env['DATABASE_URL'];
const adminToken = 'test-token-that-is-long-enough-0123';

// Needs a real PostgreSQL.
describe.skipIf(url === undefined)('schema API', () => {
  let server: Server;
  let base: string;
  let discard: () => Promise<void>;

  beforeEach(async () => {
    const sandbox = await createSandbox(url ?? '');
    discard = sandbox.discard;
    const services = createServices(sandbox.adapter);
    const app = createApp({ adminToken, log: () => undefined }, addApiRoutes(services));
    server = app.listen(0);
    await once(server, 'listening');
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('no TCP address');
    base = `http://127.0.0.1:${String(address.port)}/system/schema`;
  });

  afterEach(async () => {
    server.close();
    await discard();
  });

  async function call(path: string, body?: unknown) {
    const response = await fetch(`${base}${path}`, {
      headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
    });
    const answer: unknown = await response.json();
    return { status: response.status, answer };
  }

  const createProduct = {
    kind: 'create_table',
    table: 'product',
    columns: [{ name: 'title', type: 'string', is_nullable: true }],
  };

  async function apply(changes: unknown[], confirmDataLoss?: boolean) {
    const plan = await call('/plan', { changes });
    expect(plan.status).toBe(200);
    return call('/apply', { plan: plan.answer, confirmDataLoss });
  }

  it('previews a change without making it, then applies it', async () => {
    const plan = await call('/plan', { changes: [createProduct] });
    expect(plan).toMatchObject({
      status: 200,
      answer: { baseVersion: 0, destructive: false, steps: [{ cost: 'instant' }] },
    });
    // The list has the system tables, and no product yet.
    const listed = await call('/tables');
    expect(JSON.stringify(listed.answer)).toContain('"name":"sys_fields"');
    expect(JSON.stringify(listed.answer)).not.toContain('"name":"product"');
    await expect(call('/tables/product')).resolves.toMatchObject({ status: 404 });

    await expect(call('/apply', { plan: plan.answer })).resolves.toEqual({
      status: 200,
      answer: { version: 1 },
    });
    await expect(call('/tables/product')).resolves.toMatchObject({
      status: 200,
      answer: { name: 'product', columns: [{ name: 'id' }, { name: 'title' }] },
    });
  });

  it('needs confirmation to delete, and refuses an old plan', async () => {
    await apply([createProduct]);
    const drop = [{ kind: 'delete_table', table: 'product' }];
    const plan = await call('/plan', { changes: drop });
    await expect(call('/apply', { plan: plan.answer })).resolves.toMatchObject({ status: 409 });
    await expect(apply(drop, true)).resolves.toMatchObject({ status: 200 });
    await expect(
      call('/apply', { plan: plan.answer, confirmDataLoss: true }),
    ).resolves.toMatchObject({ status: 409 });
  });

  it('keeps the history, newest first, with the steps of a change', async () => {
    await apply([createProduct]);
    // The id sequence of "product" holds this name, so the database refuses it.
    await apply([{ kind: 'create_table', table: 'product_id_seq', columns: [] }]);
    await expect(call('/changes')).resolves.toMatchObject({
      answer: { data: [{ status: 'failed' }, { status: 'applied' }] },
    });
    await expect(call('/changes/2')).resolves.toMatchObject({
      status: 200,
      answer: { status: 'failed', steps: [{ status: 'failed' }] },
    });
    await expect(call('/changes/99')).resolves.toMatchObject({ status: 404 });
  });

  it.each<[string, string, unknown, number]>([
    [
      'a change of a system table',
      '/plan',
      { changes: [{ kind: 'delete_table', table: 'sys_tables' }] },
      400,
    ],
    ['a body without changes', '/plan', {}, 400],
    ['an unknown kind of change', '/plan', { changes: [{ kind: 'explode' }] }, 400],
    ['a body that is not a plan', '/apply', { plan: 'x' }, 400],
    ['a missing table', '/plan', { changes: [{ kind: 'delete_table', table: 'nope' }] }, 404],
  ])('refuses %s', async (_case, path, body, status) => {
    const refused = await call(path, body);
    expect(refused.status).toBe(status);
    expect(refused.answer).toHaveProperty('error.message');
  });

  it('describes a system table', async () => {
    await expect(call('/tables/sys_tables')).resolves.toMatchObject({
      status: 200,
      answer: { name: 'sys_tables' },
    });
  });

  const text = (name: string, rest: object = {}) => ({
    name,
    type: 'string',
    is_nullable: true,
    ...rest,
  });
  const table = (name: string, columns: object[] = []) => ({
    kind: 'create_table',
    table: name,
    columns,
  });
  const added = (column: object) => ({ kind: 'add_column', table: 'shelf', column });

  it.each([
    ['a reserved table name', [table('sys_x')], '0.table'],
    ['a malformed table name', [table('Shelf')], '0.table'],
    ['a name used twice in one table', [table('a', [text('b'), text('b')])], '0.columns.1.name'],
    ['a wrong setting', [table('a', [text('b', { min: 1 })])], '0.columns.0.min'],
    // The first change is carried out as two, and the second keeps its place.
    [
      'a field after one that is unique',
      [table('shelf'), added(text('a', { is_unique: true })), added(text('a'))],
      '2.column.name',
    ],
    [
      'a meaning that the type does not have',
      [table('a', [text('b'), text('c', { meaning: 'money' })])],
      '0.columns.1.meaning',
    ],
    ['a wrong default', [table('shelf'), added(text('a', { default: 1 }))], '1.column.default'],
  ])('names the input of %s', async (_what, changes, path) => {
    await expect(call('/plan', { changes })).resolves.toMatchObject({
      status: 400,
      answer: { error: { fields: [{ path }] } },
    });
  });

  it('keeps the meaning of a field and its rules', async () => {
    const site = text('site', { meaning: 'link', format: 'url' });
    const plan = await call('/plan', { changes: [table('shelf', [site])] });
    await expect(call('/apply', { plan: plan.answer })).resolves.toMatchObject({ status: 200 });
    await expect(call('/tables/shelf')).resolves.toMatchObject({
      answer: { columns: [{ name: 'id' }, { meaning: 'link', format: 'url' }] },
    });
  });

  it('proposes a free name for a table that exists, and keeps the label of a new one', async () => {
    const plan = await call('/plan', { changes: [{ ...table('box'), label: 'Hộp' }] });
    await expect(call('/apply', { plan: plan.answer })).resolves.toMatchObject({ status: 200 });
    await expect(call('/tables/box')).resolves.toMatchObject({ answer: { label: 'Hộp' } });
    await expect(call('/plan', { changes: [table('box')] })).resolves.toMatchObject({
      answer: { error: { fields: [{ message: 'the table already exists; box_2 is free' }] } },
    });
  });
});
