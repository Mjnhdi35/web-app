// Authorization and injection, including table and column names that reach SQL from metadata.
import { once } from 'node:events';
import type { Server } from 'node:http';
import { createSandbox } from '@web-app/adapter-postgres/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from './app.ts';
import { addApiRoutes } from '../routes/api.ts';
import { createServices } from '../services.ts';

const url = process.env['DATABASE_URL'];
const adminToken = 'test-token-that-is-long-enough-0123';
const hostile = 'a"; DROP TABLE sys_tables; --';
const column = (name: string) => ({ name, type: 'string', is_nullable: true });

// Needs a real PostgreSQL.
describe.skipIf(url === undefined)('security', () => {
  let server: Server;
  let base: string;
  let discard: () => Promise<void>;

  beforeEach(async () => {
    const sandbox = await createSandbox(url ?? '');
    discard = sandbox.discard;
    const services = createServices(sandbox.adapter);
    server = createApp({ adminToken, log: () => undefined }, addApiRoutes(services)).listen(0);
    await once(server, 'listening');
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('no TCP address');
    base = `http://127.0.0.1:${String(address.port)}`;
  });

  afterEach(async () => {
    server.close();
    await discard();
  });

  async function call(method: string, path: string, body?: unknown, token = adminToken) {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const answer: unknown = await response.json();
    return { status: response.status, answer };
  }

  const plan = (change: object) => call('POST', '/system/schema/plan', { changes: [change] });
  const makeNote = async () => {
    const planned = await plan({ kind: 'create_table', table: 'note', columns: [column('body')] });
    await call('POST', '/system/schema/apply', { plan: planned.answer });
  };

  it.each([
    ['POST', '/system/schema/plan'],
    ['POST', '/system/schema/apply'],
    ['GET', '/system/schema/tables'],
    ['GET', '/system/schema/tables/sys_tables'],
    ['GET', '/system/schema/changes'],
    ['GET', '/system/schema/changes/1'],
    ['GET', '/system/data/sys_tables'],
    ['POST', '/system/data/sys_tables'],
    ['PATCH', '/system/data/sys_tables'],
    ['DELETE', '/system/data/sys_tables'],
    ['POST', '/system/data/sys_tables/query'],
    ['GET', '/system/data/sys_tables/1'],
    ['PATCH', '/system/data/sys_tables/1'],
    ['DELETE', '/system/data/sys_tables/1'],
  ])('refuses %s %s without the token', async (method, path) => {
    const response = await call(method, path, undefined, 'wrong');
    expect(response.status).toBe(401);
  });

  it.each([
    ['a new table', { kind: 'create_table', table: hostile, columns: [] }],
    ['a new column', { kind: 'create_table', table: 'ok', columns: [column(hostile)] }],
    ['a renamed table', { kind: 'rename_table', table: 'note', to: hostile }],
    ['a renamed column', { kind: 'rename_column', table: 'note', column: 'body', to: hostile }],
    ['an index column', { kind: 'add_index', table: 'note', columns: [{ name: hostile }] }],
  ])('refuses a hostile name for %s', async (_case, change) => {
    await makeNote();
    await expect(plan(change)).resolves.toMatchObject({ status: 400 });
  });

  it.each([
    ['a field', { fields: [hostile] }],
    ['a filter', { filter: { column: hostile, op: 'eq', value: 1 } }],
    ['a sort', { sort: [{ field: hostile }] }],
    ['a relation', { include: { [hostile]: {} } }],
  ])('refuses a hostile name in %s of a query', async (_case, query) => {
    await makeNote();
    await expect(call('POST', '/system/data/note/query', query)).resolves.toMatchObject({
      status: 400,
    });
  });

  it('refuses a hostile table name in the path', async () => {
    const response = await call('GET', `/system/data/${encodeURIComponent(hostile)}`);
    expect(response.status).toBe(404);
  });

  it('keeps SQL sent as a value as text', async () => {
    await makeNote();
    await call('POST', '/system/data/note', { records: [{ body: hostile }] });
    const filter = { column: 'body', op: 'eq', value: hostile };
    await expect(call('POST', '/system/data/note/query', { filter })).resolves.toEqual({
      status: 200,
      answer: { data: [{ id: 1, body: hostile }] },
    });
    await expect(call('GET', '/system/data/sys_tables')).resolves.toMatchObject({ status: 200 });
  });
});
