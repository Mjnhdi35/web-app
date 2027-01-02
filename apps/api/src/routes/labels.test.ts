import { once } from 'node:events';
import type { Server } from 'node:http';
import { createSandbox } from '@web-app/adapter-postgres/testing';
import { z } from '@web-app/validation';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../http/app.ts';
import { createServices } from '../services.ts';
import { addApiRoutes } from './api.ts';

const url = process.env['DATABASE_URL'];
const adminToken = 'test-token-that-is-long-enough-0123';

const column = (name: string, type = 'string') => ({ name, type, is_nullable: true });
const times = z.object({ created_at: z.string(), updated_at: z.string() });
const rows = z.object({ data: z.array(z.record(z.string(), z.unknown())) });

// Needs a real PostgreSQL.
describe.skipIf(url === undefined)('labels, display columns and record times', () => {
  let server: Server;
  let base: string;
  let discard: () => Promise<void>;

  async function call(method: string, path: string, body?: unknown, token = adminToken) {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    const answer: unknown = text === '' ? undefined : JSON.parse(text);
    return { status: response.status, answer };
  }

  async function change(changes: unknown[], confirmDataLoss = false) {
    const plan = await call('POST', '/system/schema/plan', { changes });
    if (plan.status !== 200) return plan;
    return call('POST', '/system/schema/apply', { plan: plan.answer, confirmDataLoss });
  }

  const describeTable = (values: object) =>
    change([{ kind: 'describe', table: 'category', ...values }]);
  const table = async () => (await call('GET', '/system/schema/tables/category')).answer;

  beforeEach(async () => {
    const sandbox = await createSandbox(url ?? '');
    discard = sandbox.discard;
    const services = createServices(sandbox.adapter);
    const app = createApp(
      { adminToken, log: () => undefined, auth: services.auth },
      addApiRoutes(services),
    );
    server = app.listen(0);
    await once(server, 'listening');
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('no TCP address');
    base = `http://127.0.0.1:${String(address.port)}`;
    const columns = [column('title'), column('position', 'integer')];
    await change([{ kind: 'create_table', table: 'category', columns }]);
  });

  afterEach(async () => {
    server.close();
    await once(server, 'close');
    await discard();
  });

  it('sets, reads and removes the label and the display column', async () => {
    expect((await describeTable({ label: 'Category', displayColumn: 'title' })).status).toBe(200);
    await expect(table()).resolves.toMatchObject({ label: 'Category', displayColumn: 'title' });

    await describeTable({ label: null });
    const answer = await table();
    expect(answer).not.toHaveProperty('label');
    expect(answer).toMatchObject({ displayColumn: 'title' });
  });

  it.each<[string, object]>([
    ['a column the table lacks', { displayColumn: 'gone' }],
    ['a column that is not text', { displayColumn: 'position' }],
    ['the id', { displayColumn: 'id' }],
    ['an empty label', { label: '' }],
    ['a label over 100 characters', { label: 'x'.repeat(101) }],
    ['a label for a column', { column: 'title', label: 'Title' }],
    ['nothing to say', {}],
  ])('refuses %s', async (_case, values) => {
    expect((await describeTable(values)).status).toBe(400);
  });

  it.each<[string, object]>([
    ['is dropped', { kind: 'delete_column' }],
    ['stops being text', { kind: 'alter_column', type: 'uuid' }],
  ])('forgets the display column when it %s', async (_case, step) => {
    await describeTable({ displayColumn: 'title' });
    const done = await change([{ table: 'category', column: 'title', ...step }], true);
    expect(done.status).toBe(200);
    await expect(table()).resolves.not.toHaveProperty('displayColumn');
  });

  const recordOf = async (name: string, field: string, value: string) => {
    const found = await call('POST', `/system/data/${name}/query`, {
      filter: { column: field, op: 'eq', value },
    });
    return times.parse(rows.parse(found.answer).data[0]);
  };

  it('moves only updated_at of a role when its permissions change', async () => {
    const made = z
      .object({ id: z.int() })
      .parse((await call('POST', '/system/roles', { name: 'member' })).answer);
    const before = await recordOf('sys_roles', 'name', 'member');
    expect(before.updated_at).toBe(before.created_at);

    await call('PUT', `/system/roles/${String(made.id)}/permissions/category/read`, {});

    const after = await recordOf('sys_roles', 'name', 'member');
    expect(after.created_at).toBe(before.created_at);
    expect(Date.parse(after.updated_at)).toBeGreaterThan(Date.parse(before.updated_at));
  });

  it('moves neither time of a user for a sign-in, failed or not', async () => {
    const email = 'ann@example.test';
    await call('POST', '/system/users', { email, password: 'correct horse battery' });
    const before = await recordOf('sys_users', 'email', email);

    await call('POST', '/system/auth/sign-in', { email, password: 'not the password' });
    await call('POST', '/system/auth/sign-in', { email, password: 'correct horse battery' });

    await expect(recordOf('sys_users', 'email', email)).resolves.toEqual(before);
  });
});
