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
const origin = 'http://site.example.test';

const column = (name: string, type: string, extra: object = {}) => ({
  name,
  type,
  is_nullable: true,
  ...extra,
});
const post = {
  kind: 'create_table',
  table: 'post',
  columns: [
    column('title', 'string', { is_nullable: false }),
    column('secret', 'string'),
    column('live', 'boolean'),
    column('owner', 'integer'),
  ],
};
const identified = z.object({ token: z.string() });
const own = { column: 'owner', op: 'eq', value: { $user: 'id' } };
const live = { column: 'live', op: 'eq', value: true };

// Needs a real PostgreSQL.
describe.skipIf(url === undefined)('endpoints', () => {
  let server: Server;
  let base: string;
  let discard: () => Promise<void>;
  let ann: string;

  beforeEach(async () => {
    const sandbox = await createSandbox(url ?? '');
    discard = sandbox.discard;
    const services = createServices(sandbox.adapter);
    const app = createApp(
      {
        adminToken,
        log: () => undefined,
        auth: services.auth,
        endpoints: services.endpoints,
        corsOrigins: [origin],
      },
      addApiRoutes(services),
    );
    server = app.listen(0);
    await once(server, 'listening');
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('no TCP address');
    base = `http://127.0.0.1:${String(address.port)}`;

    await change([post]);
    const user = { email: 'ann@example.test', password: 'correct horse battery' };
    await admin('POST', '/system/users', user);
    await admin('POST', '/system/roles', { name: 'member' });
    ann = identified.parse((await call('POST', '/system/auth/sign-in', { body: user })).body).token;
    await admin('POST', '/system/data/post', {
      records: [
        { title: 'open', secret: 's1', live: true, owner: 1 },
        { title: 'draft', secret: 's2', live: false, owner: 2 },
      ],
    });
    await admin('POST', '/system/endpoints', { name: 'posts', table: 'post' });
  });

  afterEach(async () => {
    server.close();
    await once(server, 'close');
    await discard();
  });

  async function call(
    method: string,
    path: string,
    { body, token, headers }: { body?: unknown; token?: string; headers?: object } = {},
  ) {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: {
        ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...headers,
      },
      ...(body === undefined
        ? {}
        : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    });
    const text = await response.text();
    const parsed: unknown = text === '' ? undefined : JSON.parse(text);
    return { status: response.status, body: parsed, headers: response.headers };
  }
  const admin = (method: string, path: string, body?: unknown) =>
    call(method, path, { body, token: adminToken });
  async function change(changes: unknown[]) {
    const plan = await admin('POST', '/system/schema/plan', { changes });
    return admin('POST', '/system/schema/apply', { plan: plan.body, confirmDataLoss: true });
  }
  const define = (method: string, input: object) =>
    admin('PUT', `/system/endpoints/posts/methods/${method}`, input);
  const addRole = () => admin('PUT', '/system/users/1/role', { roleId: 1 });
  const rows = z.object({ data: z.array(z.record(z.string(), z.unknown())) });

  it('is closed to a stranger and to users until a method says otherwise', async () => {
    expect(await define('get', { is_public: false, fields: ['title'] })).toMatchObject({
      status: 204,
    });
    expect((await call('GET', '/api/posts')).status).toBe(401);
    expect((await call('GET', '/api/nothing')).status).toBe(401);
    expect((await call('GET', '/api/posts', { token: ann })).status).toBe(403);
    expect((await call('GET', '/api/nothing', { token: ann })).status).toBe(404);
    expect((await call('GET', '/api/posts', { token: adminToken })).status).toBe(200);
  });

  it('gives a public get the listed fields of the records in the filter only', async () => {
    await define('get', { is_public: true, fields: ['title'], filter: live });
    const found = await call('GET', '/api/posts');
    expect(found.body).toEqual({ data: [{ id: 1, title: 'open' }] });
    expect((await call('GET', '/api/posts/1')).body).toEqual({ id: 1, title: 'open' });
    expect((await call('GET', '/api/posts/2')).status).toBe(404);

    await change([{ kind: 'add_column', table: 'post', column: column('note', 'string') }]);
    await change([{ kind: 'rename_table', table: 'post', to: 'article' }]);
    expect((await call('GET', '/api/posts/1')).body).toEqual({ id: 1, title: 'open' });
  });

  it('takes limit and offset, and nothing else', async () => {
    await define('get', { is_public: true, fields: ['title'] });
    const second = await call('GET', '/api/posts?limit=1&offset=1');
    expect(rows.parse(second.body).data).toEqual([{ id: 2, title: 'draft' }]);
    expect((await call('GET', '/api/posts?include=x')).status).toBe(400);
    expect((await call('GET', '/api/posts?limit=100000')).status).toBe(400);
  });

  it('refuses a wrong token, also on a public method', async () => {
    await define('get', { is_public: true, fields: ['title'] });
    expect((await call('GET', '/api/posts', { token: 'a'.repeat(43) })).status).toBe(401);
  });

  it('lets the listed roles call, and applies a change of them to the next call', async () => {
    await addRole();
    await define('get', { is_public: false, roles: [1], fields: ['title'], filter: own });
    const found = await call('GET', '/api/posts', { token: ann });
    expect(found.body).toEqual({ data: [{ id: 1, title: 'open' }] });
    expect(found.headers.get('cache-control')).toBe('no-store');
    // The endpoint is the whole grant: the role has no permission on the table.
    expect((await call('GET', '/system/data/post', { token: ann })).status).toBe(403);

    await define('get', { is_public: false, fields: ['title'] });
    expect((await call('GET', '/api/posts', { token: ann })).status).toBe(403);
  });

  it('creates through a public post, inside its filter and fields', async () => {
    await define('post', { is_public: true, fields: ['title', 'live'], filter: live });
    const made = await call('POST', '/api/posts', { body: { title: 'new', live: true } });
    expect(made).toMatchObject({ status: 201, body: { id: 3 } });

    const hidden = await call('POST', '/api/posts', { body: { title: 'x', live: false } });
    expect(hidden.status).toBe(403);
    const unlisted = await call('POST', '/api/posts', { body: { title: 'x', secret: 's' } });
    expect(unlisted).toMatchObject({
      status: 400,
      body: { error: { fields: [{ path: '0.secret', message: 'no such field' }] } },
    });
    const all = await admin('GET', '/system/data/post?total=true');
    expect(all.body).toMatchObject({ total: 3 });
  });

  it('does not read the body of a caller it refuses', async () => {
    await define('post', { is_public: false, fields: ['title'] });
    // Unreadable JSON would answer 400 if it were read.
    expect((await call('POST', '/api/posts', { body: '{' })).status).toBe(401);
    expect((await call('POST', '/api/posts', { body: '{', token: ann })).status).toBe(403);
    expect((await call('POST', '/api/posts', { body: '{', token: adminToken })).status).toBe(400);
  });

  it('changes and removes for a listed role, within its filter', async () => {
    await addRole();
    await define('patch', { is_public: false, roles: [1], fields: ['title'], filter: own });
    await define('delete', { is_public: false, roles: [1], filter: own });

    const patch = (id: number) =>
      call('PATCH', `/api/posts/${String(id)}`, { body: { title: 'mine' }, token: ann });
    expect(await patch(1)).toMatchObject({ status: 200, body: { id: 1 } });
    expect((await patch(2)).status).toBe(404);
    expect((await call('DELETE', '/api/posts/2', { token: ann })).status).toBe(404);
    expect((await call('DELETE', '/api/posts/1', { token: ann })).status).toBe(200);
  });

  it.each<[string, string, object, string]>([
    ['a public patch', 'patch', { is_public: true, fields: ['title'] }, 'only get and post'],
    ['a public delete', 'delete', { is_public: true }, 'only get and post'],
    [
      'roles on a public method',
      'get',
      { is_public: true, roles: [1], fields: ['title'] },
      'roles',
    ],
    ['$user without a caller', 'get', { is_public: true, fields: ['title'], filter: own }, '$user'],
    ['no fields', 'get', { is_public: false }, 'needs fields'],
    ['fields on delete', 'delete', { is_public: false, fields: ['title'] }, 'takes no fields'],
    [
      'a post that cannot create',
      'post',
      { is_public: false, fields: ['live'] },
      'must list title',
    ],
    ['an unknown field', 'get', { is_public: false, fields: ['gone'] }, 'no field gone'],
    ['an unknown role', 'get', { is_public: false, roles: [9], fields: ['title'] }, 'no role'],
  ])('refuses %s', async (_case, method, input, message) => {
    const refused = await define(method, input);
    expect(refused.status).toBe(400);
    expect(z.object({ error: z.object({ message: z.string() }) }).parse(refused.body)).toSatisfy(
      (body: { error: { message: string } }) => body.error.message.includes(message),
    );
  });

  it('takes no system table and no taken name', async () => {
    const make = (name: string, table: string) =>
      admin('POST', '/system/endpoints', { name, table });
    expect((await make('people', 'sys_users')).status).toBe(400);
    expect((await make('posts', 'post')).status).toBe(409);
    expect((await make('other', 'gone')).status).toBe(404);
    expect((await call('POST', '/system/endpoints', { body: {}, token: ann })).status).toBe(403);
  });

  it('keeps a field that a filter of its method uses', async () => {
    await define('get', { is_public: true, fields: ['title'], filter: live });
    const refused = await change([{ kind: 'delete_column', table: 'post', column: 'live' }]);
    expect(refused.status).toBe(400);
    await admin('DELETE', '/system/endpoints/posts/methods/get');
    const removed = await change([{ kind: 'delete_column', table: 'post', column: 'live' }]);
    expect(removed.status).toBe(200);
    expect((await call('GET', '/api/posts')).status).toBe(401);
  });

  it('describes to each caller only what they may call', async () => {
    await define('get', { is_public: true, fields: ['title'] });
    await define('post', { is_public: false, fields: ['title'] });
    const paths = async (token?: string) => {
      const found = await call('GET', '/openapi.json', token === undefined ? {} : { token });
      const document = z
        .object({ openapi: z.literal('3.1.0'), paths: z.record(z.string(), z.looseObject({})) })
        .parse(found.body);
      return Object.fromEntries(
        Object.entries(document.paths).map(([path, item]) => [path, Object.keys(item)]),
      );
    };
    await expect(paths()).resolves.toEqual({ '/api/posts': ['get'], '/api/posts/{id}': ['get'] });
    await expect(paths(adminToken)).resolves.toMatchObject({ '/api/posts': ['get', 'post'] });
    const text = JSON.stringify((await call('GET', '/openapi.json')).body);
    expect(text).not.toContain('secret');
  });

  it('lets a page of a listed origin read, and no other', async () => {
    await define('get', { is_public: true, fields: ['title'] });
    const allowed = await call('GET', '/api/posts', { headers: { origin } });
    expect(allowed.headers.get('access-control-allow-origin')).toBe(origin);
    const preflight = await call('OPTIONS', '/api/posts', {
      headers: { origin, 'access-control-request-method': 'POST' },
    });
    expect(preflight.status).toBe(204);
    const other = await call('GET', '/api/posts', { headers: { origin: 'http://other.test' } });
    expect(other.headers.get('access-control-allow-origin')).toBeNull();
  });
});
