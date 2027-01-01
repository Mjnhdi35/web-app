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
const password = 'correct horse battery';
const column = (name: string, type: string) => ({ name, type, is_nullable: true });
const read = z.object({
  title: z.string(),
  price: z.string(),
  at: z.string(),
  extra: z.unknown(),
});
const issued = z.object({ token: z.string() });
const record = {
  title: 'first',
  price: '4.50',
  at: '2026-03-04T09:30:00.123456Z',
  extra: { b: 1, a: [true] },
  secret: 'abc',
};

// Needs a real PostgreSQL.
describe.skipIf(url === undefined)('an update that says what it expects', () => {
  let server: Server;
  let base: string;
  let discard: () => Promise<void>;

  beforeEach(async () => {
    const sandbox = await createSandbox(url ?? '');
    discard = sandbox.discard;
    const services = createServices(sandbox.adapter);
    const app = createApp(
      { adminToken, log: () => undefined, auth: services.auth, endpoints: services.endpoints },
      addApiRoutes(services),
    );
    server = app.listen(0);
    await once(server, 'listening');
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('no TCP address');
    base = `http://127.0.0.1:${String(address.port)}`;
    const columns = [
      column('title', 'string'),
      { ...column('price', 'decimal'), precision: 10, scale: 2 },
      column('at', 'datetime'),
      column('extra', 'json'),
      column('secret', 'string'),
    ];
    const changes = [{ kind: 'create_table', table: 'item', columns }];
    const plan = await call('POST', '/system/schema/plan', { changes });
    await call('POST', '/system/schema/apply', { plan: plan.answer });
    expect(await call('POST', '/system/data/item', { records: [record] })).toMatchObject({
      status: 201,
    });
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
    const text = await response.text();
    const answer: unknown = text === '' ? undefined : JSON.parse(text);
    return { status: response.status, answer };
  }

  const update = (expected: object, values: object, token?: string) =>
    call('PATCH', '/system/data/item', { ids: [1], expected, values }, token);

  it('saves when every field is as it was read, whatever its type', async () => {
    const { answer } = await call('GET', '/system/data/item/1');
    const { title, price, at, extra } = read.parse(answer);

    const saved = await update({ title, price, at, extra }, { title: 'second', extra: null });

    expect(saved).toEqual({ status: 200, answer: { ids: [1] } });
    expect(await update({ extra: null }, { extra: 1 })).toMatchObject({ status: 200 });
  });

  it('refuses a save over a newer one, names the field and changes nothing', async () => {
    await update({ title: 'first' }, { title: 'by ann' });

    const late = await update(
      { title: 'first', price: '4.50' },
      { title: 'by bob', price: '5.00' },
    );

    expect(late).toMatchObject({
      status: 409,
      answer: { error: { fields: [{ path: 'title' }] } },
    });
    expect(await call('GET', '/system/data/item/1')).toMatchObject({
      answer: { title: 'by ann', price: '4.50' },
    });
  });

  it('keeps two saves of different fields', async () => {
    await update({ title: 'first' }, { title: 'by ann' });
    await update({ price: '4.50' }, { price: '5.00' });

    expect(await call('GET', '/system/data/item/1')).toMatchObject({
      answer: { title: 'by ann', price: '5.00' },
    });
  });

  it('answers no id for a record that is gone', async () => {
    await call('DELETE', '/system/data/item/1');

    expect(await update({ title: 'first' }, { title: 'x' })).toEqual({
      status: 200,
      answer: { ids: [] },
    });
  });

  it('refuses expected fields without one id, of no field or of a wrong type', async () => {
    const values = { title: 'x' };
    const filter = { column: 'title', op: 'eq', value: 'first' };

    for (const body of [
      { filter, expected: { title: 'first' }, values },
      { ids: [1, 2], expected: { title: 'first' }, values },
      { ids: [1], expected: 'first', values },
      { ids: [1], expected: { nope: 1 }, values },
      { ids: [1], expected: { price: 'many' }, values },
    ]) {
      expect(await call('PATCH', '/system/data/item', body)).toMatchObject({ status: 400 });
    }
  });

  it('does not tell what a field holds that the caller may not read', async () => {
    await call('POST', '/system/users', { email: 'ann@example.test', password });
    await call('POST', '/system/roles', { name: 'editor' });
    await call('PUT', '/system/users/1/role', { roleId: 1 });
    const fields = ['title'];
    await call('PUT', '/system/roles/1/permissions/item/read', { fields });
    await call('PUT', '/system/roles/1/permissions/item/update', { fields });
    const signedIn = await call('POST', '/system/auth/sign-in', {
      email: 'ann@example.test',
      password,
    });
    const { token } = issued.parse(signedIn.answer);

    for (const secret of ['abc', 'wrong']) {
      expect(await update({ secret }, { title: 'x' }, token)).toMatchObject({
        status: 400,
        answer: { error: { fields: [{ path: 'secret', message: 'no such field' }] } },
      });
    }
  });
});
