import { once } from 'node:events';
import type { Server } from 'node:http';
import { createSandbox } from '@web-app/adapter-postgres/testing';
import { administrator, type Caller } from '@web-app/access';
import { ModelService } from '@web-app/records';
import type { Module } from '@web-app/kernel';
import express, { type Express } from 'express';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../http/app.ts';
import { handleError } from '../http/errors.ts';
import { createServices, type Services } from '../services.ts';
import { addApiRoutes } from './api.ts';
import { onlyAdministrator } from './auth.ts';

const url = process.env['DATABASE_URL'];
const adminToken = 'test-token-that-is-long-enough-0123';

// Needs a real PostgreSQL.
describe.skipIf(url === undefined)('who a request is from', () => {
  let services: Services;
  let discard: () => Promise<void>;
  let server: Server | undefined;
  /** The callers the model class of `post` was given. */
  let seen: Caller[];
  /** What an administrator-only read and a plain read answered to that caller. */
  let asked: Promise<unknown>[];

  const spy: Module = {
    name: 'spy',
    register: (registry) => {
      registry.model(
        'post',
        class extends ModelService {
          override async page(caller: Caller, query?: unknown) {
            seen.push(caller);
            asked.push(
              services.definitions.listTables(caller),
              services.records.list(caller, 'other'),
            );
            await Promise.allSettled(asked);
            return super.page(caller, query);
          }
        },
      );
    },
  };

  beforeEach(async () => {
    seen = [];
    asked = [];
    const sandbox = await createSandbox(url ?? '');
    discard = sandbox.discard;
    services = createServices(sandbox.adapter, { sessionDays: 7, modules: [spy] });
    await services.start();
    const columns = [{ name: 'title', type: 'string', is_nullable: true }] as const;
    const plan = await services.changes.plan(administrator, [
      { kind: 'create_table', table: 'post', columns: [...columns] },
      { kind: 'create_table', table: 'other', columns: [...columns] },
    ]);
    await services.changes.apply(administrator, plan);
  });

  afterEach(async () => {
    server?.close();
    if (server !== undefined) await once(server, 'close');
    server = undefined;
    await discard();
  });

  async function listen(app: Express) {
    server = app.listen(0);
    await once(server, 'listening');
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('no TCP address');
    return `http://127.0.0.1:${String(address.port)}`;
  }

  const json = (method: string, body: unknown) => ({
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

  it('refuses every route that was mounted without the token', async () => {
    const app = express();
    app.use(express.json());
    addApiRoutes(services)(app);
    app.use(handleError);
    const base = await listen(app);

    const user = { email: 'eve@example.test', password: 'correct horse battery' };
    const answers = await Promise.all([
      fetch(`${base}/system/users`, json('POST', user)),
      fetch(`${base}/system/roles`, json('POST', { name: 'eve' })),
      fetch(`${base}/system/endpoints`, json('POST', { name: 'open', table: 'post' })),
      fetch(`${base}/system/schema/tables`),
      fetch(`${base}/system/data/sys_users`),
      fetch(`${base}/system/data/post`, json('POST', { records: [{ title: 'x' }] })),
    ]);
    expect(answers.map((answer) => answer.status)).toEqual([401, 401, 401, 401, 401, 401]);
    await expect(services.records.list(administrator, 'sys_users')).resolves.toEqual([]);
    await expect(services.records.list(administrator, 'post')).resolves.toEqual([]);
  });

  it('does not take a request without a caller for the administrator', async () => {
    const app = express();
    app.use(onlyAdministrator, (_request, response) => {
      response.json({ reached: true });
    });
    app.use(handleError);
    const base = await listen(app);

    expect((await fetch(`${base}/anything`)).status).toBe(401);
    expect((await fetch(`${base}/system/data/post`)).status).toBe(401);
  });

  it('gives a stranger on a public endpoint no right but the endpoint', async () => {
    await services.endpoints.create(administrator, { name: 'posts', table: 'post' });
    await services.endpoints.setMethod(administrator, 'posts', 'get', {
      is_public: true,
      fields: ['title'],
    });
    const app = createApp(
      { adminToken, log: () => undefined, endpoints: services.endpoints },
      addApiRoutes(services),
    );
    const base = await listen(app);

    expect((await fetch(`${base}/api/posts`)).status).toBe(200);
    expect(seen).toEqual(['anonymous']);
    const [tables, others] = await Promise.allSettled(asked);
    expect(tables).toMatchObject({ status: 'rejected', reason: { code: 'forbidden' } });
    expect(others).toMatchObject({ status: 'rejected', reason: { code: 'forbidden' } });
  });
});
