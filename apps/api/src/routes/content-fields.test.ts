import { createSandbox } from '@web-app/adapter-postgres/testing';
import { administrator } from '@web-app/access';
import type { SchemaChange } from '@web-app/schema-change';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServices, type Services } from '../services.ts';

const url = process.env['DATABASE_URL'];

const column = (
  name: string,
  type: 'string' | 'text' | 'integer' | 'datetime' | 'time',
  extra: object = {},
) => ({ name, type, is_nullable: true, ...extra });

const post: SchemaChange = {
  kind: 'create_table',
  table: 'post',
  columns: [
    column('title', 'string', { label: 'Title' }),
    column('slug', 'string', { format: 'slug' }),
    column('contact', 'string', { format: 'email' }),
    column('status', 'string', { choices: ['draft', 'live'], default: 'draft' }),
    column('at', 'time'),
    column('body', 'string', { widget: 'textarea' }),
    column('created_at', 'datetime', { auto: 'created_at' }),
    column('updated_at', 'datetime', { auto: 'updated_at' }),
    column('created_by', 'integer', { auto: 'created_by' }),
    column('updated_by', 'integer', { auto: 'updated_by' }),
  ],
};

// Needs a real PostgreSQL.
describe.skipIf(url === undefined)('content fields', () => {
  let services: Services;
  let discard: () => Promise<void>;

  beforeEach(async () => {
    const sandbox = await createSandbox(url ?? '');
    discard = sandbox.discard;
    services = createServices(sandbox.adapter);
    await change(post);
  });

  afterEach(async () => {
    await discard();
  });

  async function change(...changes: SchemaChange[]) {
    const plan = await services.changes.plan(administrator, changes);
    return services.changes.apply(administrator, plan, { confirmDataLoss: true });
  }
  const create = (values: object) => services.records.create(administrator, 'post', [values]);
  const read = (id: number) => services.records.get(administrator, 'post', id);
  const alter = { kind: 'alter_column', table: 'post' } as const;

  it('describes the settings of each field', async () => {
    const table = await services.definitions.getTable(administrator, 'post');
    const named = Object.fromEntries(table.columns.map((c) => [c.name, c]));
    expect(named['title']).toMatchObject({ label: 'Title' });
    expect(named['slug']).toMatchObject({ format: 'slug' });
    expect(named['status']).toMatchObject({ choices: ['draft', 'live'], default: 'draft' });
    expect(named['at']).toMatchObject({ type: 'time' });
    expect(named['body']).toMatchObject({ widget: 'textarea' });
    expect(named['created_by']).toMatchObject({ auto: 'created_by' });
  });

  it('keeps values that pass the rules', async () => {
    await create({ slug: 'a-b-1', contact: 'ann@example.test', status: 'live', at: '09:30' });
    await expect(read(1)).resolves.toMatchObject({ slug: 'a-b-1', at: '09:30:00' });
  });

  it.each([
    ['slug', 'A b', 'must be a slug: a-z, 0-9 and -'],
    ['contact', 'nobody', 'must be an email address'],
    ['status', 'gone', 'must be one of draft, live'],
    ['at', '25:00', 'must be of type time'],
  ])('refuses %s = %s', async (field, value, message) => {
    await expect(create({ [field]: value })).rejects.toMatchObject({
      fields: [{ path: `0.${field}`, message }],
    });
  });

  it('sets who and when itself, and keeps the creation on update', async () => {
    const before = new Date().toISOString();
    await create({ title: 'one' });
    const made = await read(1);
    expect(made).toMatchObject({ created_by: null, updated_by: null });
    expect(String(made['created_at']) >= before).toBe(true);
    expect(made['updated_at']).toBe(made['created_at']);

    await services.users.createUser(administrator, {
      email: 'ann@example.test',
      password: 'correct horse battery',
    });
    await services.roles.createRole(administrator, { name: 'writer' });
    for (const action of ['read', 'update', 'create']) {
      await services.roles.grant(administrator, 1, 'post', action, { fields: ['title'] });
    }
    await services.roles.assignRole(administrator, 1, { roleId: 1 });
    const ann = { userId: 1 };
    await services.records.update(ann, 'post', { ids: [1] }, { title: 'two' });
    await services.records.create(ann, 'post', [{ title: 'three' }]);

    const changed = await read(1);
    expect(changed).toMatchObject({ created_by: null, updated_by: 1 });
    expect(changed['created_at']).toBe(made['created_at']);
    await expect(read(2)).resolves.toMatchObject({ created_by: 1, updated_by: 1 });
  });

  it('refuses a value for a field the server sets', async () => {
    const refused = { fields: [{ path: '0.created_by', message: 'is set by the server' }] };
    await expect(create({ created_by: 7 })).rejects.toMatchObject(refused);
    await create({});
    await expect(
      services.records.update(administrator, 'post', { ids: [1] }, { updated_at: null }),
    ).rejects.toMatchObject({ fields: [{ path: 'updated_at' }] });
  });

  it('changes choices only while every stored value is among them', async () => {
    await create({ status: 'live' });
    await expect(change({ ...alter, column: 'status', choices: ['draft'] })).rejects.toThrow(
      'post.status: 1 record(s) hold none of the choices',
    );
    await change({ ...alter, column: 'status', choices: ['draft', 'live', 'old'] });
    await expect(create({ status: 'old' })).resolves.toEqual([2]);
    await change({ ...alter, column: 'status', choices: null });
    await expect(create({ status: 'anything' })).resolves.toEqual([3]);
  });

  it('adds a format only to a field that holds no value', async () => {
    await create({ title: 'Not a slug' });
    await expect(change({ ...alter, column: 'title', format: 'slug' })).rejects.toThrow(
      'a format needs an empty field',
    );
    await change({ ...alter, column: 'body', widget: null, format: 'slug' });
  });

  it.each<[string, ReturnType<typeof column>, string]>([
    ['choices on a number', column('x', 'integer', { choices: ['a'] }), 'are for string fields'],
    [
      'a format with choices',
      column('x', 'string', { format: 'email', choices: ['a'] }),
      'not both',
    ],
    [
      'a default outside the choices',
      column('x', 'string', { choices: ['a'], default: 'b' }),
      'default',
    ],
    ['a widget on a number', column('x', 'integer', { widget: 'text' }), 'a widget is for text'],
    ['auto with another type', column('x', 'string', { auto: 'created_at' }), 'needs the type'],
    [
      'auto that must be filled',
      column('x', 'datetime', { auto: 'created_at', is_nullable: false }),
      'must be nullable',
    ],
  ])('refuses %s', async (_case, wanted, message) => {
    const added: SchemaChange = { kind: 'add_column', table: 'post', column: wanted };
    await expect(change(added)).rejects.toThrow(message);
  });

  it('takes no automatic field on users', async () => {
    const wanted = column('seen_at', 'datetime', { auto: 'updated_at' });
    await expect(
      change({ kind: 'add_column', table: 'sys_users', column: wanted }),
    ).rejects.toThrow('users take no automatic field');
  });
});
