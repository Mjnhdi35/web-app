import { once } from 'node:events';
import type { Server } from 'node:http';
import { createSandbox } from '@web-app/adapter-postgres/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from '@web-app/validation';
import { createApp } from '../http/app.ts';
import { createServices } from '../services.ts';
import { addApiRoutes } from './api.ts';

const url = process.env['DATABASE_URL'];
const adminToken = 'test-token-that-is-long-enough-0123';
const password = 'correct horse battery';

const add = (column: object) => ({ kind: 'add_column', table: 'sys_users', column });
const fullName = add({ name: 'full_name', type: 'string', length: 20, is_nullable: true });

// Needs a real PostgreSQL.
describe.skipIf(url === undefined)('fields of your own on sys_users', () => {
  let server: Server;
  let base: string;
  let discard: () => Promise<void>;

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
  });

  afterEach(async () => {
    server.close();
    server.closeAllConnections();
    await discard();
  });

  async function send(token: string, method: string, path: string, body?: unknown) {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    const answer: unknown = text === '' ? undefined : JSON.parse(text);
    return { status: response.status, answer };
  }
  const admin = (method: string, path: string, body?: unknown) =>
    send(adminToken, method, path, body);
  const plan = (...changes: object[]) => admin('POST', '/system/schema/plan', { changes });

  async function change(changes: object[], confirmDataLoss = false) {
    const planned = z.object({ steps: z.array(z.unknown()) }).loose();
    const made = planned.parse((await plan(...changes)).answer);
    const applied = await admin('POST', '/system/schema/apply', { plan: made, confirmDataLoss });
    expect(applied.status).toBe(200);
  }

  async function signIn(email: string): Promise<string> {
    const { answer } = await send('', 'POST', '/system/auth/sign-in', { email, password });
    return z.object({ token: z.string() }).parse(answer).token;
  }

  const newUser = (fields?: object) =>
    admin('POST', '/system/users', {
      email: 'ann@example.test',
      password,
      ...(fields && { fields }),
    });
  const me = async () =>
    (await send(await signIn('ann@example.test'), 'GET', '/system/auth/me')).answer;

  it('adds a field, writes it, reads it through me and deletes it', async () => {
    await change([fullName]);
    await expect(newUser({ full_name: 'Ann' })).resolves.toMatchObject({ status: 201 });
    await expect(me()).resolves.toEqual({
      id: 1,
      email: 'ann@example.test',
      is_disabled: false,
      is_administrator: false,
      fields: { full_name: 'Ann' },
    });
    await admin('PATCH', '/system/users/1', { fields: { full_name: 'Ann Lee' } });
    await expect(me()).resolves.toMatchObject({ fields: { full_name: 'Ann Lee' } });
    await change([{ kind: 'delete_column', table: 'sys_users', column: 'full_name' }], true);
    await expect(me()).resolves.toEqual({
      id: 1,
      email: 'ann@example.test',
      is_disabled: false,
      is_administrator: false,
    });
  });

  it('renames and retypes a field, and keeps the value', async () => {
    await change([fullName]);
    await newUser({ full_name: 'Ann' });
    await change([
      { kind: 'rename_column', table: 'sys_users', column: 'full_name', to: 'name' },
      { kind: 'alter_column', table: 'sys_users', column: 'name', length: 40 },
    ]);
    await expect(me()).resolves.toMatchObject({ fields: { name: 'Ann' } });
  });

  it('never returns the password hash, and lists the field with the users', async () => {
    await change([fullName]);
    await newUser({ full_name: 'Ann' });
    const listed = await admin('GET', '/system/data/sys_users');
    expect(JSON.stringify(listed.answer)).toContain('"full_name":"Ann"');
    expect(JSON.stringify([listed.answer, await me()])).not.toContain('password');
  });

  it.each([
    ['an unknown field', { nick: 'a' }],
    ['a system column', { role_id: 1 }],
    ['the hidden column', { password_hash: 'x' }],
    ['the id', { id: 9 }],
    ['a value over the length', { full_name: 'a'.repeat(21) }],
  ])('refuses to write %s', async (_case, fields) => {
    await change([fullName]);
    await expect(newUser(fields)).resolves.toMatchObject({ status: 400 });
    await newUser();
    await expect(admin('PATCH', '/system/users/1', { fields })).resolves.toMatchObject({
      status: 400,
    });
  });

  it.each([
    [
      'a required field without a default',
      add({ name: 'age', type: 'integer', is_nullable: false }),
    ],
    ['a unique field', add({ name: 'nick', type: 'string', is_nullable: true, is_unique: true })],
    ['a system column name', add({ name: 'email', type: 'string', is_nullable: true })],
    ['deleting a system column', { kind: 'delete_column', table: 'sys_users', column: 'email' }],
    [
      'renaming a system column',
      { kind: 'rename_column', table: 'sys_users', column: 'is_disabled', to: 'off' },
    ],
    [
      'retyping a system column',
      { kind: 'alter_column', table: 'sys_users', column: 'email', length: 300 },
    ],
    ['deleting the table', { kind: 'delete_table', table: 'sys_users' }],
    [
      'a field on another system table',
      {
        kind: 'add_column',
        table: 'sys_roles',
        column: { name: 'x', type: 'text', is_nullable: true },
      },
    ],
  ])('refuses %s', async (_case, wanted) => {
    await expect(plan(wanted)).resolves.toMatchObject({ status: 400 });
  });

  it('refuses to make a field required without a default', async () => {
    await change([fullName]);
    const required = { kind: 'alter_column', table: 'sys_users', column: 'full_name' };
    await expect(plan({ ...required, is_nullable: false })).resolves.toMatchObject({ status: 400 });
  });
});
