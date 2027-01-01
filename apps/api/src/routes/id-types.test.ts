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
const own = '01890a5d-ac96-774b-bcce-b302099a8057';
const unknown = '01890a5d-ac96-774b-bcce-b302099a8058';

const title = { name: 'title', type: 'string', is_nullable: true };
const reference = (table: string, name: string, target: string, reverseName: string) => ({
  kind: 'add_reference',
  table,
  name,
  target,
  reverseName,
  is_nullable: true,
});

// A message is identified by a UUID, a room by a number, and each refers to the other kind.
const chat = [
  { kind: 'create_table', table: 'room', columns: [title] },
  { kind: 'create_table', table: 'message', idType: 'uuid', columns: [title] },
  { kind: 'create_table', table: 'reply', idType: 'integer', columns: [title] },
  reference('message', 'room', 'room', 'messages'),
  reference('reply', 'message', 'message', 'replies'),
];

const made = z.object({ ids: z.array(z.uuid()) });

// Needs a real PostgreSQL.
describe.skipIf(url === undefined)('the primary key a table describes', () => {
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
    expect(await change(chat)).toMatchObject({ status: 200 });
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
    const text = await response.text();
    const answer: unknown = text === '' ? undefined : JSON.parse(text);
    return { status: response.status, answer };
  }

  async function change(changes: unknown[]) {
    const plan = await call('POST', '/system/schema/plan', { changes });
    if (plan.status !== 200) return plan;
    return call('POST', '/system/schema/apply', { plan: plan.answer });
  }

  const create = (table: string, ...records: unknown[]) =>
    call('POST', `/system/data/${table}`, { records });

  it('is described, and a reference takes the type of its target', async () => {
    await expect(call('GET', '/system/schema/tables/room')).resolves.toMatchObject({
      answer: { columns: [{ name: 'id', type: 'integer' }, { name: 'title' }] },
    });
    await expect(call('GET', '/system/schema/tables/message')).resolves.toMatchObject({
      answer: {
        columns: [
          { name: 'id', type: 'uuid' },
          { name: 'title' },
          { name: 'room_id', type: 'integer' },
        ],
      },
    });
    await expect(call('GET', '/system/schema/tables/reply')).resolves.toMatchObject({
      answer: {
        columns: [
          { name: 'id', type: 'integer' },
          { name: 'title' },
          { name: 'message_id', type: 'uuid' },
        ],
      },
    });
  });

  it('makes a UUID for each record, answered in the order of the records', async () => {
    const titles = ['a', 'b', 'c', 'd', 'e'];
    const answer = await create('message', ...titles.map((text) => ({ title: text })));
    const { ids } = made.parse(answer.answer);
    for (const [index, id] of ids.entries()) {
      await expect(call('GET', `/system/data/message/${id}`)).resolves.toMatchObject({
        answer: { id, title: titles[index] },
      });
    }
  });

  it('takes the UUID a caller made, once', async () => {
    await expect(
      create('message', { id: own.toUpperCase(), title: 'offline' }),
    ).resolves.toMatchObject({ status: 201, answer: { ids: [own] } });
    await expect(
      create('message', { title: 'new' }, { id: own, title: 'again' }),
    ).resolves.toMatchObject({ status: 409 });
    await expect(call('GET', '/system/data/message')).resolves.toMatchObject({
      answer: { data: [{ id: own, title: 'offline' }] },
    });
  });

  it('links nested records across both kinds', async () => {
    await expect(
      create('room', {
        title: 'r',
        messages: [{ id: own, title: 'm', replies: [{ title: 'x' }] }],
      }),
    ).resolves.toMatchObject({ status: 201, answer: { ids: [1] } });
    await expect(
      call('POST', '/system/data/room/query', {
        include: { messages: { include: { replies: {} } } },
      }),
    ).resolves.toMatchObject({
      answer: {
        data: [{ id: 1, messages: [{ id: own, room_id: 1, replies: [{ message_id: own }] }] }],
      },
    });
  });

  it('changes and deletes by either kind', async () => {
    await create('message', { id: own, title: 'a' });
    await create('room', { title: 'a' });
    for (const path of [`/system/data/message/${own}`, '/system/data/room/1']) {
      await expect(call('PATCH', path, { title: 'b' })).resolves.toMatchObject({
        status: 200,
        answer: { title: 'b' },
      });
      await expect(call('DELETE', path)).resolves.toMatchObject({ status: 200 });
      await expect(call('GET', path)).resolves.toMatchObject({ status: 404 });
    }
  });

  it.each<[string, string, string, unknown, number]>([
    ['an id that is no UUID', 'POST', '/system/data/message', { records: [{ id: 'x' }] }, 400],
    [
      'a number as the id of a UUID table',
      'POST',
      '/system/data/message',
      { records: [{ id: 7 }] },
      400,
    ],
    ['an id for a table that counts', 'POST', '/system/data/room', { records: [{ id: 7 }] }, 400],
    ['a number in the address of a UUID table', 'GET', '/system/data/message/1', undefined, 400],
    [
      'a UUID in the address of a counting table',
      'GET',
      `/system/data/room/${own}`,
      undefined,
      400,
    ],
    ['a number in a delete of a UUID table', 'DELETE', '/system/data/message', { ids: [1] }, 400],
    ['a UUID in a delete of a counting table', 'DELETE', '/system/data/room', { ids: [own] }, 400],
    ['an unknown UUID', 'GET', `/system/data/message/${unknown}`, undefined, 404],
  ])('refuses %s', async (_case, method, path, body, status) => {
    await expect(call(method, path, body)).resolves.toMatchObject({ status });
  });

  it('never changes an id', async () => {
    await create('message', { id: own });
    await expect(
      call('PATCH', `/system/data/message/${own}`, { id: unknown }),
    ).resolves.toMatchObject({
      status: 400,
      answer: { error: { fields: [{ path: 'id', message: 'cannot be changed' }] } },
    });
  });

  it('refuses an unknown kind, and a relation on a column of the other type', async () => {
    const table = { kind: 'create_table', table: 'tag', columns: [] };
    await expect(change([{ ...table, idType: 'text' }])).resolves.toMatchObject({ status: 400 });
    const column = { name: 'message_id', type: 'integer', is_nullable: true };
    await expect(
      change([
        { ...table, columns: [column] },
        {
          kind: 'add_relation',
          table: 'tag',
          column: 'message_id',
          target: 'message',
          name: 'message',
        },
      ]),
    ).resolves.toMatchObject({
      status: 400,
      answer: {
        error: {
          message: 'tag.message_id: a relation to message needs a column of type uuid',
        },
      },
    });
  });

  it('is what an endpoint asks for and describes', async () => {
    await call('POST', '/system/endpoints', { name: 'messages', table: 'message' });
    for (const method of ['get', 'post']) {
      await call('PUT', `/system/endpoints/messages/methods/${method}`, {
        is_public: true,
        fields: ['title'],
      });
    }
    await expect(call('POST', '/api/messages', { id: own, title: 'a' })).resolves.toMatchObject({
      status: 201,
      answer: { id: own },
    });
    await expect(call('GET', `/api/messages/${own}`)).resolves.toMatchObject({
      answer: { id: own, title: 'a' },
    });
    await expect(call('GET', '/openapi.json')).resolves.toMatchObject({
      answer: {
        paths: {
          '/api/messages/{id}': {
            get: { parameters: [{ name: 'id', schema: { type: 'string', format: 'uuid' } }] },
          },
        },
      },
    });
  });
});
