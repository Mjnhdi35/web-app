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
const issued = z.object({ token: z.string() });

// Needs a real PostgreSQL.
describe.skipIf(url === undefined)('the administrator role', () => {
  let server: Server;
  let base: string;
  let discard: () => Promise<void>;

  const call = async (token: string, method: string, path: string, body?: unknown) => {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    const answer: unknown = text === '' ? undefined : JSON.parse(text);
    return { status: response.status, body: answer };
  };
  const session = async (email: string) => {
    const answer = await call(adminToken, 'POST', '/system/auth/sign-in', { email, password });
    return issued.parse(answer.body).token;
  };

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

    await call(adminToken, 'POST', '/system/users', { email: 'ann@example.test', password });
    await call(adminToken, 'POST', '/system/roles', { name: 'owner', is_administrator: true });
    await call(adminToken, 'PUT', '/system/users/1/role', { roleId: 1 });
  });

  afterEach(async () => {
    const closed = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await closed;
    await discard();
  });

  it('lets a session do what the environment token does', async () => {
    const token = await session('ann@example.test');

    await expect(call(token, 'GET', '/system/auth/me')).resolves.toMatchObject({
      body: { is_administrator: true },
    });
    await expect(call(token, 'GET', '/system/schema/tables')).resolves.toMatchObject({
      status: 200,
    });
    await expect(call(token, 'POST', '/system/roles', { name: 'member' })).resolves.toMatchObject({
      status: 201,
    });
    await expect(call(token, 'GET', '/system/data/sys_users')).resolves.toMatchObject({
      status: 200,
    });
  });

  it('gives a machine token of the same user none of it', async () => {
    const answer = await call(adminToken, 'POST', '/system/users/1/tokens', { name: 'script' });
    const { token } = issued.parse(answer.body);

    await expect(call(token, 'GET', '/system/schema/tables')).resolves.toMatchObject({
      status: 403,
    });
    await expect(call(token, 'POST', '/system/roles', { name: 'mine' })).resolves.toMatchObject({
      status: 403,
    });
    await expect(call(token, 'GET', '/system/data/sys_users')).resolves.toMatchObject({
      status: 403,
    });
  });

  it('ends with the role, on the next request of the same session', async () => {
    const token = await session('ann@example.test');
    await call(adminToken, 'DELETE', '/system/users/1/role');

    await expect(call(token, 'GET', '/system/schema/tables')).resolves.toMatchObject({
      status: 403,
    });
    await expect(call(token, 'GET', '/system/auth/me')).resolves.toMatchObject({
      body: { is_administrator: false },
    });
  });

  it('is not given by a role made without it', async () => {
    await call(adminToken, 'POST', '/system/roles', { name: 'member' });
    await call(adminToken, 'PUT', '/system/users/1/role', { roleId: 2 });
    const token = await session('ann@example.test');

    await expect(call(token, 'GET', '/system/schema/tables')).resolves.toMatchObject({
      status: 403,
    });
  });

  it('records who changed the schema', async () => {
    const token = await session('ann@example.test');
    const plan = await call(token, 'POST', '/system/schema/plan', {
      changes: [{ kind: 'create_table', table: 'note', columns: [] }],
    });
    await call(token, 'POST', '/system/schema/apply', { plan: plan.body });

    await expect(call(token, 'GET', '/system/schema/changes')).resolves.toMatchObject({
      body: { data: [{ actor_id: 1 }] },
    });
  });
});
