import { createSandbox } from '@web-app/adapter-postgres/testing';
import { administrator, anonymous } from '@web-app/access';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServices, type Services } from '../services.ts';

const url = process.env['DATABASE_URL'];

const column = (name: string, type: 'string' | 'integer') => ({ name, type, is_nullable: true });
const relation = (table: string, columnName: string, target: string, reverseName: string) => ({
  kind: 'add_relation' as const,
  table,
  column: columnName,
  target,
  name: `${columnName}_record`,
  reverseName,
  onDelete: 'restrict' as const,
});

// Needs a real PostgreSQL. The column that links a nested record to the one around it is
// filled by the server from the relation, whatever the field list of the caller says.
describe.skipIf(url === undefined)('the parent column of a nested create', () => {
  let services: Services;
  let discard: () => Promise<void>;
  const member = { userId: 1 };

  beforeEach(async () => {
    const sandbox = await createSandbox(url ?? '');
    discard = sandbox.discard;
    services = createServices(sandbox.adapter);
    const plan = await services.changes.plan(administrator, [
      { kind: 'create_table', table: 'note', columns: [column('title', 'string')] },
      {
        kind: 'create_table',
        table: 'comment',
        columns: [column('body', 'string'), column('note', 'integer')],
      },
      {
        kind: 'create_table',
        table: 'post',
        columns: [column('title', 'string'), column('parent', 'integer')],
      },
      relation('comment', 'note', 'note', 'comments'),
      relation('post', 'parent', 'post', 'replies'),
    ]);
    await services.changes.apply(administrator, plan);

    await services.users.createUser(administrator, {
      email: 'ann@example.test',
      password: 'correct horse battery',
    });
    const role = await services.roles.createRole(administrator, { name: 'member' });
    await services.roles.assignRole(administrator, member.userId, { roleId: role });
    await services.roles.grant(administrator, role, 'note', 'create', { fields: ['title'] });
    await services.roles.grant(administrator, role, 'comment', 'create', { fields: ['body'] });
    // One record to aim at, so that a chosen parent would be a real one.
    await services.records.create(administrator, 'note', [{ title: 'theirs' }]);
    await services.records.create(administrator, 'post', [{ title: 'theirs' }]);
  });

  afterEach(async () => {
    await discard();
  });

  async function publicPost() {
    await services.endpoints.create(administrator, { name: 'posts', table: 'post' });
    await services.endpoints.setMethod(administrator, 'posts', 'post', {
      is_public: true,
      fields: ['title'],
    });
    const call = await services.endpoints.resolve('posts', 'post', anonymous);
    if (call === undefined) throw new Error('the endpoint is public');
    return call;
  }

  it('is filled from the record around it, though the role does not list it', async () => {
    await services.records.create(member, 'note', [{ title: 'mine', comments: [{ body: 'b' }] }]);

    await expect(services.records.list(administrator, 'comment')).resolves.toMatchObject([
      { body: 'b', note: 2 },
    ]);
  });

  it('cannot be chosen by a user', async () => {
    await expect(
      services.records.create(member, 'note', [
        { title: 'mine', comments: [{ body: 'b', note: 1 }] },
      ]),
    ).rejects.toMatchObject({
      fields: [
        { path: '0.comments.0.note', message: 'no such field' },
        { path: '0.comments.0.note', message: 'is set by the relation' },
      ],
    });
    await expect(services.records.list(administrator, 'comment')).resolves.toEqual([]);
    await expect(services.records.list(administrator, 'note')).resolves.toHaveLength(1);
  });

  it('is filled the same way through a public post on a table related to itself', async () => {
    const call = await publicPost();

    await call.create({ title: 'mine', replies: [{ title: 'reply' }] });

    await expect(services.records.list(administrator, 'post')).resolves.toMatchObject([
      { id: 1, parent: null },
      { id: 2, parent: null },
      { id: 3, title: 'reply', parent: 2 },
    ]);
  });

  it('cannot be chosen by a stranger', async () => {
    const call = await publicPost();

    await expect(
      call.create({ title: 'mine', replies: [{ title: 'reply', parent: 1 }] }),
    ).rejects.toMatchObject({
      fields: [
        { path: '0.replies.0.parent', message: 'no such field' },
        { path: '0.replies.0.parent', message: 'is set by the relation' },
      ],
    });
    await expect(call.create({ title: 'mine', parent: 1 })).rejects.toMatchObject({
      fields: [{ path: '0.parent', message: 'no such field' }],
    });
    await expect(services.records.list(administrator, 'post')).resolves.toHaveLength(1);
  });
});
