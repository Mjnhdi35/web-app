import { once } from 'node:events';
import type { Server } from 'node:http';
import { createSandbox } from '@web-app/adapter-postgres/testing';
import type { Adapter } from '@web-app/database';
import { z } from '@web-app/validation';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../http/app.ts';
import { createServices } from '../services.ts';
import { addApiRoutes } from './api.ts';

const url = process.env['DATABASE_URL'];
const adminToken = 'test-token-that-is-long-enough-0123';

const column = (name: string, type = 'string') => ({ name, type, is_nullable: true });
const addOwn = (table: string, name: string, type = 'string', rest: object = {}) => ({
  kind: 'add_column',
  table,
  column: { ...column(name, type), ...rest },
});
const write = (table: string, values: object, field?: string) => ({
  kind: 'describe',
  table,
  ...(field === undefined ? {} : { column: field }),
  values,
});
const described = z.looseObject({
  extra: z.record(z.string(), z.unknown()).optional(),
  columns: z.array(
    z.looseObject({ name: z.string(), extra: z.record(z.string(), z.unknown()).optional() }),
  ),
});

// Needs a real PostgreSQL.
describe.skipIf(url === undefined)('own columns on the tables that describe tables', () => {
  let server: Server;
  let base: string;
  let discard: () => Promise<void>;
  let locked: (readonly string[])[];

  async function call(method: string, path: string, body?: unknown) {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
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

  async function applied(changes: unknown[], confirmDataLoss = false) {
    const done = await change(changes, confirmDataLoss);
    expect(done).toMatchObject({ status: 200 });
  }

  const table = async (name = 'category') =>
    described.parse((await call('GET', `/system/schema/tables/${name}`)).answer);
  const fieldOf = async (field: string, name = 'category') =>
    (await table(name)).columns.find((one) => one.name === field);

  beforeEach(async () => {
    const sandbox = await createSandbox(url ?? '');
    discard = sandbox.discard;
    locked = [];
    const adapter: Adapter = {
      ...sandbox.adapter,
      changeSchema: (work) =>
        sandbox.adapter.changeSchema((writer) =>
          work({
            ...writer,
            lockTables: (names) => {
              locked.push(names);
              return writer.lockTables(names);
            },
          }),
        ),
    };
    const services = createServices(adapter);
    const app = createApp(
      { adminToken, log: () => undefined, auth: services.auth },
      addApiRoutes(services),
    );
    server = app.listen(0);
    await once(server, 'listening');
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('no TCP address');
    base = `http://127.0.0.1:${String(address.port)}`;
    await applied([{ kind: 'create_table', table: 'category', columns: [column('title')] }]);
  });

  afterEach(async () => {
    server.close();
    await once(server, 'close');
    await discard();
  });

  it('adds a column to sys_tables, writes it for one table and reads it back', async () => {
    await applied([addOwn('sys_tables', 'icon')]);
    expect((await table()).extra).toEqual({ icon: null });

    await applied([write('category', { icon: 'tag' })]);

    expect((await table()).extra).toEqual({ icon: 'tag' });
    const listed = await call('GET', '/system/data/sys_tables?limit=100');
    const { data } = z
      .object({ data: z.array(z.looseObject({ name: z.string() })) })
      .parse(listed.answer);
    expect(data.find((one) => one.name === 'category')).toMatchObject({ icon: 'tag' });
  });

  it('adds a json column to sys_fields and writes it for one column', async () => {
    await applied([addOwn('sys_fields', 'ui', 'json')]);

    await applied([write('category', { ui: { width: 2 } }, 'title')]);

    await expect(fieldOf('title')).resolves.toMatchObject({ extra: { ui: { width: 2 } } });
  });

  it('adds a column and writes it in one plan', async () => {
    // A list reaches the database as JSON only when the new column is known as one.
    await applied([
      addOwn('sys_fields', 'tags', 'json'),
      write('category', { tags: [1] }, 'title'),
    ]);

    await expect(fieldOf('title')).resolves.toMatchObject({ extra: { tags: [1] } });
  });

  it('locks a metadata table it changes, sys_tables before sys_fields', async () => {
    locked = [];
    await applied([addOwn('sys_fields', 'hint'), addOwn('sys_tables', 'icon')]);

    expect(locked).toEqual([['sys_tables', 'sys_fields']]);
  });

  it('still creates, extends and renames tables', async () => {
    const required = (name: string, fallback: string) => ({
      is_nullable: false,
      default: fallback,
    });
    await applied([
      addOwn('sys_tables', 'icon', 'string', required('icon', 'box')),
      addOwn('sys_fields', 'hint', 'string', required('hint', 'none')),
    ]);

    await applied([{ kind: 'create_table', table: 'product', columns: [column('name')] }]);
    await applied([addOwn('product', 'price', 'integer')]);
    await applied([{ kind: 'rename_column', table: 'product', column: 'price', to: 'cost' }]);
    await applied([{ kind: 'rename_table', table: 'product', to: 'article' }]);

    const article = await table('article');
    expect(article.extra).toEqual({ icon: 'box' });
    await expect(fieldOf('cost', 'article')).resolves.toMatchObject({ extra: { hint: 'none' } });
  });

  it('renames, retypes and deletes a column that was added', async () => {
    await applied([addOwn('sys_tables', 'icon'), write('category', { icon: '7' })]);
    await applied([
      { kind: 'rename_column', table: 'sys_tables', column: 'icon', to: 'rank' },
      { kind: 'alter_column', table: 'sys_tables', column: 'rank', type: 'integer' },
    ]);
    expect((await table()).extra).toEqual({ rank: 7 });

    const drop = { kind: 'delete_column', table: 'sys_tables', column: 'rank' };
    expect((await change([drop])).status).toBe(409);
    await applied([drop], true);

    await expect(table()).resolves.not.toHaveProperty('extra');
  });

  it.each<[string, object]>([
    ['deleting name', { kind: 'delete_column', column: 'name' }],
    ['deleting type', { kind: 'delete_column', column: 'type' }],
    ['renaming name', { kind: 'rename_column', column: 'name', to: 'title' }],
    ['retyping type', { kind: 'alter_column', column: 'type', type: 'text' }],
  ])('refuses %s of sys_fields', async (_case, step) => {
    const answer = await call('POST', '/system/schema/plan', {
      changes: [{ table: 'sys_fields', ...step }],
    });

    expect(answer.status).toBe(400);
    expect(JSON.stringify(answer.answer)).toContain('a system column cannot be changed');
  });

  it.each(['sys_tables', 'sys_fields'])(
    'refuses a required column without a default on %s',
    async (name) => {
      const needed = addOwn(name, 'icon', 'string', { is_nullable: false });
      expect((await call('POST', '/system/schema/plan', { changes: [needed] })).status).toBe(400);

      await applied([addOwn(name, 'icon')]);
      const tighten = { kind: 'alter_column', table: name, column: 'icon', is_nullable: false };
      expect((await call('POST', '/system/schema/plan', { changes: [tighten] })).status).toBe(400);
    },
  );

  it.each<[string, object]>([
    ['a system column of the table record', write('category', { name: 'other' })],
    ['a system column of the field record', write('category', { type: 'text' }, 'title')],
    ['a column nothing has', write('category', { gone: 1 })],
    ['a value of the wrong type', write('category', { rank: 'high' })],
    ['a value for the id column', write('category', { hint: 'x' }, 'id')],
    ['no value at all', write('category', {})],
  ])('refuses to write %s', async (_case, step) => {
    await applied([addOwn('sys_tables', 'rank', 'integer'), addOwn('sys_fields', 'hint')]);

    expect((await change([step])).status).toBe(400);

    expect((await table()).extra).toEqual({ rank: null });
  });
});
