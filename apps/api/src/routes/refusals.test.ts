// Refusals that must not tell more than they should, and races while signing in.
import { createSandbox } from '@web-app/adapter-postgres/testing';
import { administrator } from '@web-app/access';
import type { Adapter } from '@web-app/database';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServices } from '../services.ts';

const url = process.env['DATABASE_URL'];
const email = 'ann@example.test';
const password = 'correct horse battery';

// Needs a real PostgreSQL.
describe.skipIf(url === undefined)('a caller who is refused', () => {
  let adapter: Adapter;
  let discard: () => Promise<void>;

  beforeEach(async () => {
    ({ adapter, discard } = await createSandbox(url ?? ''));
    await createServices(adapter).users.createUser(administrator, { email, password });
  });
  afterEach(async () => {
    await discard();
  });

  it('is told the same of a missing table and of one that is not granted', async () => {
    const { records, changes } = createServices(adapter);
    const plan = await changes.plan(administrator, [
      { kind: 'create_table', table: 'note', columns: [] },
    ]);
    await changes.apply(administrator, plan);
    const ann = { userId: 1 };
    for (const table of ['note', 'nowhere']) {
      const refused = (action: string) => ({
        code: 'forbidden',
        message: `${table}: ${action} is not granted`,
      });
      await expect(records.list(ann, table)).rejects.toMatchObject(refused('read'));
      await expect(records.create(ann, table, [{}])).rejects.toMatchObject(refused('create'));
      await expect(records.delete(ann, table, { ids: [1] })).rejects.toMatchObject(
        refused('delete'),
      );
    }
    await expect(records.list(administrator, 'nowhere')).rejects.toMatchObject({
      code: 'not_found',
    });
  });

  it.each([
    ['the password is changed', { password: 'another long password' }],
    ['the user is disabled', { is_disabled: true }],
  ])('gets no session when %s while the old password is compared', async (_case, change) => {
    const { users } = createServices(adapter);
    let writes = 0;
    const { auth } = createServices({
      ...adapter,
      writeRecords: async (work) => {
        writes += 1;
        // The first write counts the attempt; the second one opens the session.
        if (writes === 2) await users.updateUser(administrator, 1, change);
        return adapter.writeRecords(work);
      },
    });

    await expect(auth.signIn({ email, password }, '127.0.0.1')).resolves.toBeUndefined();
    expect(writes).toBe(2);
    await expect(
      createServices(adapter).records.list(administrator, 'sys_sessions'),
    ).resolves.toEqual([]);
  });

  it('gets no machine token while disabled', async () => {
    const { users } = createServices(adapter);
    await users.updateUser(administrator, 1, { is_disabled: true });
    await expect(users.issueToken(administrator, 1, { name: 'ci' })).rejects.toMatchObject({
      code: 'conflict',
    });
  });
});
