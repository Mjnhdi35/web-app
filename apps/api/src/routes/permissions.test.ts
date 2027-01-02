import { once } from 'node:events';
import type { Server } from 'node:http';
import { createSandbox } from '@web-app/adapter-postgres/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from '@web-app/validation';
import { createApp } from '../http/app.ts';
import { addApiRoutes } from './api.ts';
import { createServices } from '../services.ts';

const url = process.env['DATABASE_URL'];
const adminToken = 'test-token-that-is-long-enough-0123';

const column = (name: string, type: string) => ({ name, type, is_nullable: true });
const reference = (
  table: string,
  column: string,
  target: string,
  name: string,
  rest: object = {},
) => ({ kind: 'add_relation', table, column, target, name, ...rest });

const schema = [
  {
    kind: 'create_table',
    table: 'note',
    columns: [column('title', 'string'), column('secret', 'string'), column('owner', 'integer')],
  },
  {
    kind: 'create_table',
    table: 'comment',
    columns: [column('body', 'string'), column('note_id', 'integer'), column('owner', 'integer')],
  },
  { kind: 'create_table', table: 'tag', columns: [column('label', 'string')] },
  {
    kind: 'create_table',
    table: 'note_tag',
    columns: [column('note_id', 'integer'), column('tag_id', 'integer')],
  },
  reference('comment', 'note_id', 'note', 'note', { reverseName: 'comments' }),
  reference('note_tag', 'note_id', 'note', 'note'),
  reference('note_tag', 'tag_id', 'tag', 'tag'),
  {
    kind: 'add_many_to_many',
    table: 'note',
    name: 'tags',
    through: 'note_tag',
    column: 'note_id',
    targetColumn: 'tag_id',
  },
];

const own = { column: 'owner', op: 'eq', value: { $user: 'id' } };

// Needs a real PostgreSQL.
describe.skipIf(url === undefined)('roles and permissions', () => {
  let server: Server;
  let base: string;
  let discard: () => Promise<void>;
  let token: string;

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

    await change(schema);
    for (const email of ['ann@example.test', 'bob@example.test']) {
      await admin('POST', '/system/users', { email, password: 'correct horse battery' });
    }
    await admin('POST', '/system/roles', { name: 'member' });
    await admin('PUT', '/system/users/1/role', { roleId: 1 });
    // Ann is user 1. Note 1 is hers, note 2 is not.
    await admin('POST', '/system/data/note', {
      records: [
        { title: 'mine', secret: 's1', owner: 1 },
        { title: 'theirs', secret: 's2', owner: 2 },
      ],
    });
    await admin('POST', '/system/data/comment', {
      records: [
        { body: 'by ann', note_id: 1, owner: 1 },
        { body: 'by bob', note_id: 1, owner: 2 },
      ],
    });
    await admin('POST', '/system/data/tag', { records: [{ label: 'red' }] });
    await admin('POST', '/system/data/note_tag', { records: [{ note_id: 1, tag_id: 1 }] });
    const session = await request('POST', '/system/auth/sign-in', '', {
      email: 'ann@example.test',
      password: 'correct horse battery',
    });
    token = z.object({ token: z.string() }).parse(session.answer).token;
  });

  afterEach(async () => {
    server.close();
    await discard();
  });

  async function request(method: string, path: string, bearer: string, body?: unknown) {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: {
        ...(bearer === '' ? {} : { authorization: `Bearer ${bearer}` }),
        'content-type': 'application/json',
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    const answer: unknown = text === '' ? undefined : JSON.parse(text);
    return { status: response.status, answer };
  }

  const admin = (method: string, path: string, body?: unknown) =>
    request(method, path, adminToken, body);
  const ann = (method: string, path: string, body?: unknown) => request(method, path, token, body);

  async function change(changes: unknown[]) {
    const plan = await admin('POST', '/system/schema/plan', { changes });
    if (plan.status !== 200) return plan;
    return admin('POST', '/system/schema/apply', { plan: plan.answer, confirmDataLoss: true });
  }

  const grant = async (table: string, action: string, body: object = {}) => {
    const granted = await admin('PUT', `/system/roles/1/permissions/${table}/${action}`, body);
    expect(granted.status).toBe(204);
  };
  const query = (table: string, body: object = {}) =>
    ann('POST', `/system/data/${table}/query`, body);
  const stored = async (table: string) =>
    z
      .object({ data: z.array(z.unknown()) })
      .parse((await admin('GET', `/system/data/${table}`)).answer).data;

  it.each([
    ['GET', '/system/data/note', undefined],
    ['GET', '/system/data/note/1', undefined],
    ['POST', '/system/data/note', { records: [{ title: 'x' }] }],
    ['PATCH', '/system/data/note/1', { title: 'x' }],
    ['DELETE', '/system/data/note/1', undefined],
    ['GET', '/system/data/sys_users', undefined],
    ['GET', '/system/schema/tables', undefined],
    ['POST', '/system/roles', { name: 'more' }],
  ])('refuses %s %s without a grant', async (method, path, body) => {
    await expect(ann(method, path, body)).resolves.toMatchObject({ status: 403 });
    await expect(stored('note')).resolves.toHaveLength(2);
  });

  it('shows only the records of the filter', async () => {
    await grant('note', 'read', { filter: own });
    await expect(ann('GET', '/system/data/note')).resolves.toMatchObject({
      status: 200,
      answer: { data: [{ id: 1, title: 'mine' }] },
    });
    await expect(ann('GET', '/system/data/note/2')).resolves.toMatchObject({ status: 404 });
    const either = { or: [{ column: 'id', op: 'gt', value: 0 }] };
    const found = await query('note', { filter: either });
    expect(found.answer).toMatchObject({ data: [{ id: 1 }] });
    expect(JSON.stringify(found.answer)).not.toContain('theirs');
  });

  it('counts and searches only what the filter and fields allow', async () => {
    await grant('note', 'read', { filter: own, fields: ['title'] });
    await expect(query('note', { total: true })).resolves.toMatchObject({
      answer: { data: [{ id: 1 }], total: 1 },
    });
    const search = (column: string, value: string) =>
      query('note', { filter: { column, op: 'contains', value }, total: true });
    await expect(search('title', 'their')).resolves.toMatchObject({
      answer: { data: [], total: 0 },
    });
    await expect(search('secret', 's')).resolves.toMatchObject({ status: 400 });
  });

  it.each([
    ['fields', { fields: ['secret'] }],
    ['a filter', { filter: { column: 'secret', op: 'eq', value: 's1' } }],
    ['a sort', { sort: [{ field: 'secret' }] }],
  ])('refuses a forbidden field in %s', async (_case, body) => {
    await grant('note', 'read', { fields: ['title'] });
    await expect(query('note', body)).resolves.toMatchObject({ status: 400 });
    const all = await query('note');
    expect(all.answer).toMatchObject({ data: [{ id: 1, title: 'mine' }, { id: 2 }] });
    expect(JSON.stringify(all.answer)).not.toContain('secret');
  });

  it('applies the filter and fields of a related table in include and filter', async () => {
    await grant('note', 'read', { filter: own });
    await grant('comment', 'read', { filter: own, fields: ['body', 'note_id'] });
    await expect(query('note', { include: { comments: {} } })).resolves.toMatchObject({
      status: 200,
      answer: { data: [{ comments: [{ body: 'by ann' }] }] },
    });
    const hidden = { related: 'comments', where: { column: 'body', op: 'eq', value: 'by bob' } };
    await expect(query('note', { filter: hidden })).resolves.toMatchObject({
      answer: { data: [] },
    });
    await expect(
      query('note', { include: { comments: { fields: ['owner'] } } }),
    ).resolves.toMatchObject({ status: 400 });
    await expect(query('note', { filter: { related: 'comments' } })).resolves.toMatchObject({
      answer: { data: [{ id: 1 }] },
    });
  });

  it('refuses a relation whose column is forbidden', async () => {
    await grant('note', 'read');
    await grant('comment', 'read', { fields: ['body'] });
    await expect(query('comment', { include: { note: {} } })).resolves.toMatchObject({
      status: 400,
    });
    await expect(query('note', { include: { comments: {} } })).resolves.toMatchObject({
      status: 400,
    });
  });

  it.each([
    ['a related table', 'comments', ['note']],
    ['a junction table', 'tags', ['note', 'tag']],
    ['the far table of a junction', 'tags', ['note', 'note_tag']],
  ])('needs read on %s', async (_case, relation, granted) => {
    for (const table of granted) await grant(table, 'read');
    await expect(query('note', { include: { [relation]: {} } })).resolves.toMatchObject({
      status: 403,
    });
    await expect(query('note', { filter: { related: relation } })).resolves.toMatchObject({
      status: 403,
    });
  });

  it('includes a many-to-many relation with read on every table', async () => {
    for (const table of ['note', 'note_tag', 'tag']) await grant(table, 'read');
    await expect(query('note', { include: { tags: {} } })).resolves.toMatchObject({
      status: 200,
      answer: { data: [{ tags: [{ label: 'red' }] }, { tags: [] }] },
    });
  });

  it('creates only records inside the filter, with permitted fields', async () => {
    await grant('note', 'create', { filter: own, fields: ['title', 'owner'] });
    const create = (...records: object[]) => ann('POST', '/system/data/note', { records });
    await expect(create({ title: 'a', secret: 'x', owner: 1 })).resolves.toMatchObject({
      status: 400,
    });
    await expect(create({ title: 'a', owner: 1 }, { title: 'b', owner: 2 })).resolves.toMatchObject(
      { status: 403 },
    );
    await expect(stored('note')).resolves.toHaveLength(2);
    await expect(create({ title: 'a', owner: 1 })).resolves.toMatchObject({ status: 201 });
  });

  it('saves nothing when a nested create is not permitted', async () => {
    await grant('note', 'create');
    const records = [{ title: 'n', comments: [{ body: 'c' }] }];
    await expect(ann('POST', '/system/data/note', { records })).resolves.toMatchObject({
      status: 403,
    });
    await expect(stored('note')).resolves.toHaveLength(2);
    await grant('comment', 'create');
    await expect(ann('POST', '/system/data/note', { records })).resolves.toMatchObject({
      status: 201,
    });
  });

  it('updates only its own records and keeps them inside the filter', async () => {
    await grant('note', 'read');
    await grant('note', 'update', { filter: own, fields: ['title', 'owner'] });
    await expect(ann('PATCH', '/system/data/note/2', { title: 'x' })).resolves.toMatchObject({
      status: 404,
    });
    await expect(
      ann('PATCH', '/system/data/note', { ids: [1, 2], values: { secret: 'x' } }),
    ).resolves.toMatchObject({ status: 400 });
    await expect(ann('PATCH', '/system/data/note/1', { owner: 2 })).resolves.toMatchObject({
      status: 403,
    });
    await expect(
      ann('PATCH', '/system/data/note', { ids: [1, 2], values: { title: 'new' } }),
    ).resolves.toMatchObject({ status: 200, answer: { ids: [1] } });
    await expect(stored('note')).resolves.toMatchObject([
      { title: 'new', owner: 1 },
      { title: 'theirs', owner: 2 },
    ]);
  });

  it('answers an update by someone who cannot read with the ids', async () => {
    await grant('note', 'update');
    await expect(ann('PATCH', '/system/data/note/1', { title: 'new' })).resolves.toEqual({
      status: 200,
      answer: { ids: [1] },
    });
  });

  it('does not let a write filter probe hidden fields or records', async () => {
    await grant('note', 'delete');
    const bySecret = { filter: { column: 'secret', op: 'eq', value: 's2' } };
    await expect(ann('DELETE', '/system/data/note', bySecret)).resolves.toMatchObject({
      status: 403,
    });
    await grant('note', 'read', { filter: own, fields: ['title'] });
    await expect(ann('DELETE', '/system/data/note', bySecret)).resolves.toMatchObject({
      status: 400,
    });
    const theirs = { filter: { column: 'title', op: 'eq', value: 'theirs' } };
    await expect(ann('DELETE', '/system/data/note', theirs)).resolves.toMatchObject({
      status: 200,
      answer: { ids: [] },
    });
    await expect(stored('note')).resolves.toHaveLength(2);
  });

  it('deletes only matching records', async () => {
    await grant('tag', 'delete', { filter: { column: 'label', op: 'eq', value: 'blue' } });
    await expect(ann('DELETE', '/system/data/tag/1')).resolves.toMatchObject({ status: 404 });
    await expect(stored('tag')).resolves.toHaveLength(1);
  });

  it('keeps a grant through renames and drops it when taken away', async () => {
    await grant('note', 'read', { filter: own, fields: ['title'] });
    await change([
      { kind: 'rename_column', table: 'note', column: 'owner', to: 'author' },
      { kind: 'rename_column', table: 'note', column: 'title', to: 'name' },
    ]);
    await expect(query('note')).resolves.toMatchObject({
      answer: { data: [{ id: 1, name: 'mine' }] },
    });
    await admin('DELETE', '/system/roles/1/permissions/note/read');
    await expect(query('note')).resolves.toMatchObject({ status: 403 });
  });

  it('gives nothing once the role is removed or deleted', async () => {
    await grant('note', 'read');
    await admin('DELETE', '/system/users/1/role');
    await expect(query('note')).resolves.toMatchObject({ status: 403 });
    await admin('PUT', '/system/users/1/role', { roleId: 1 });
    await expect(query('note')).resolves.toMatchObject({ status: 200 });
    await expect(admin('DELETE', '/system/roles/1')).resolves.toMatchObject({ status: 204 });
    await expect(query('note')).resolves.toMatchObject({ status: 403 });
  });

  it.each([
    ['delete_column', { kind: 'delete_column', table: 'note', column: 'owner' }],
    ['alter_column', { kind: 'alter_column', table: 'note', column: 'owner', type: 'string' }],
  ])('refuses %s of a column a filter uses', async (_case, step) => {
    await grant('note', 'read', { filter: own });
    await expect(change([step])).resolves.toMatchObject({ status: 400 });
  });

  it('removes a deleted column from the fields, without widening them', async () => {
    await grant('note', 'read', { fields: ['secret'] });
    await change([{ kind: 'delete_column', table: 'note', column: 'secret' }]);
    await expect(query('note')).resolves.toMatchObject({
      answer: { data: [{ id: 1 }, { id: 2 }] },
    });
    expect(JSON.stringify((await query('note')).answer)).not.toContain('mine');
  });

  it('deletes the permissions of a deleted table', async () => {
    await grant('tag', 'read');
    await change([{ kind: 'delete_table', table: 'note_tag' }]);
    await change([{ kind: 'delete_table', table: 'tag' }]);
    await expect(stored('sys_permissions')).resolves.toEqual([]);
  });

  it.each([
    ['a system table', '/system/roles/1/permissions/sys_users/read', {}, 400],
    ['an unknown table', '/system/roles/1/permissions/nope/read', {}, 404],
    ['an unknown action', '/system/roles/1/permissions/note/own', {}, 400],
    ['an unknown role', '/system/roles/9/permissions/note/read', {}, 404],
    ['an unknown field', '/system/roles/1/permissions/note/read', { fields: ['nope'] }, 400],
    ['an empty list of fields', '/system/roles/1/permissions/note/read', { fields: [] }, 400],
    [
      'a filter on an unknown column',
      '/system/roles/1/permissions/note/read',
      { filter: { column: 'nope', op: 'is_null', value: true } },
      400,
    ],
    [
      'the user id compared with text',
      '/system/roles/1/permissions/note/read',
      { filter: { column: 'title', op: 'eq', value: { $user: 'id' } } },
      400,
    ],
  ])('refuses a grant for %s', async (_case, path, body, status) => {
    await expect(admin('PUT', path, body)).resolves.toMatchObject({ status });
  });
});
