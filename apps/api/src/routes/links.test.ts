import { createSandbox } from '@web-app/adapter-postgres/testing';
import { administrator } from '@web-app/access';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServices, type Services } from '../services.ts';

const url = process.env['DATABASE_URL'];
const title = { name: 'title', type: 'string', is_nullable: true } as const;

// Needs a real PostgreSQL. Links are records of the junction table, so its permissions count.
describe.skipIf(url === undefined)('links written with a record', () => {
  let services: Services;
  let discard: () => Promise<void>;
  const member = { userId: 1 };

  beforeEach(async () => {
    const sandbox = await createSandbox(url ?? '');
    discard = sandbox.discard;
    services = createServices(sandbox.adapter);
    const plan = await services.changes.plan(administrator, [
      { kind: 'create_table', table: 'post', columns: [title] },
      { kind: 'create_table', table: 'tag', columns: [title] },
      { kind: 'link_tables', table: 'post', name: 'tags', target: 'tag', reverseName: 'posts' },
    ]);
    await services.changes.apply(administrator, plan);
    await services.records.create(
      administrator,
      'tag',
      ['a', 'b', 'c', 'secret'].map((name) => ({ title: name })),
    );
    await services.users.createUser(administrator, {
      email: 'ann@example.test',
      password: 'correct horse battery',
    });
    const role = await services.roles.createRole(administrator, { name: 'member' });
    await services.roles.assignRole(administrator, member.userId, { roleId: role });
    for (const action of ['read', 'create', 'update'] as const) {
      await services.roles.grant(administrator, role, 'post', action, {});
    }
    await services.roles.grant(administrator, role, 'tag', 'read', {
      filter: { column: 'title', op: 'ne', value: 'secret' },
    });
  });

  afterEach(async () => {
    await discard();
  });

  const allow = (...actions: ('create' | 'delete')[]) =>
    Promise.all(
      actions.map((action) => services.roles.grant(administrator, 1, 'post_tags', action, {})),
    );
  const tagsOf = async (id: number) => {
    const [post] = await services.records.list(administrator, 'post', {
      filter: { column: 'id', op: 'eq', value: id },
      include: { tags: { fields: ['title'] } },
    });
    return JSON.stringify(post?.['tags']).match(/[a-z]+(?="})/g) ?? [];
  };
  const create = (values: object, caller: typeof administrator | typeof member = administrator) =>
    services.records.create(caller, 'post', [values]);
  const update = (values: object, caller: typeof administrator | typeof member = administrator) =>
    services.records.update(caller, 'post', { ids: [1] }, values);

  it('are made with a new record, and added and removed with a change', async () => {
    await create({ title: 'x', tags: { add: [1, 2, 2] } });
    await expect(tagsOf(1)).resolves.toEqual(['a', 'b']);
    await update({ title: 'y', tags: { add: [3], remove: [1] } });
    await expect(tagsOf(1)).resolves.toEqual(['b', 'c']);
    // A link that is there already, or gone already, is what was asked for.
    await update({ tags: { add: [2, 1], remove: [4] } });
    await expect(tagsOf(1)).resolves.toEqual(['a', 'b', 'c']);
  });

  it('are undone together with the record', async () => {
    await expect(create({ title: 'x', tags: { add: [1, 99] } })).rejects.toMatchObject({
      fields: [{ path: '0.tags.add.1', message: 'no such record' }],
    });
    await expect(services.records.list(administrator, 'post')).resolves.toEqual([]);
    await create({ title: 'x' });
    await expect(update({ title: 'y', tags: { add: [99] } })).rejects.toMatchObject({
      fields: [{ path: 'tags.add.0' }],
    });
    await expect(services.records.list(administrator, 'post')).resolves.toMatchObject([
      { title: 'x' },
    ]);
  });

  it('need the permissions of the junction table', async () => {
    await create({ title: 'x', tags: { add: [1] } });
    await expect(create({ title: 'y', tags: { add: [1] } }, member)).rejects.toMatchObject({
      code: 'forbidden',
    });
    await allow('create');
    await create({ title: 'y', tags: { add: [1] } }, member);
    await expect(update({ tags: { remove: [1] } }, member)).rejects.toMatchObject({
      code: 'forbidden',
    });
    await expect(tagsOf(1)).resolves.toEqual(['a']);
    await allow('delete');
    await update({ tags: { remove: [1] } }, member);
    await expect(tagsOf(1)).resolves.toEqual([]);
  });

  it('answer the same for a record that is hidden and one that is not there', async () => {
    await allow('create');
    const refusals = await Promise.all(
      [4, 99].map((id) =>
        create({ title: 'x', tags: { add: [id] } }, member).then(
          () => 'written',
          (error: unknown) => JSON.stringify(error),
        ),
      ),
    );
    expect(refusals[0]).toBe(refusals[1]);
    expect(refusals[0]).not.toBe('written');
  });

  it.each([
    ['a plain list', [1]],
    ['an unknown key', { set: [1] }],
    ['an id of another type', { add: ['01890a5d-ac96-774b-bcce-b302099a8057'] }],
    ['removal of an id of another type', { remove: ['01890a5d-ac96-774b-bcce-b302099a8057'] }],
  ])('refuse %s', async (_case, tags) => {
    await create({ title: 'x' });
    await expect(update({ tags })).rejects.toMatchObject({ fields: { length: 1 } });
  });

  it('are returned up to a number for each record', async () => {
    await create({ title: 'x', tags: { add: [3, 2, 1] } });
    await create({ title: 'y', tags: { add: [1, 2] } });
    const first = (include: object) =>
      services.records.list(administrator, 'post', { fields: ['id'], include });
    await expect(first({ tags: { fields: ['title'], limit: 2 } })).resolves.toMatchObject([
      // The first links made, in the order of the records they lead to.
      { id: 1, tags: [{ title: 'b' }, { title: 'c' }] },
      { id: 2, tags: [{ title: 'a' }, { title: 'b' }] },
    ]);
  });
});
