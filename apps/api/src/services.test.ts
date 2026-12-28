import { createSandbox } from '@web-app/adapter-postgres/testing';
import { administrator, type Adapter } from '@web-app/core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createServices } from './services.ts';

const url = process.env['DATABASE_URL'];

// Needs a real PostgreSQL.
describe.skipIf(url === undefined)('createServices', () => {
  let adapter: Adapter;
  let discard: () => Promise<void>;

  beforeAll(async () => {
    ({ adapter, discard } = await createSandbox(url ?? ''));
  });
  afterAll(async () => {
    await discard();
  });

  it('builds every service, and closing closes the adapter once', async () => {
    const close = vi.fn(() => Promise.resolve());
    const services = createServices({ ...adapter, close });

    await expect(services.definitions.listTables(administrator)).resolves.not.toHaveLength(0);
    await expect(services.changes.listChanges(administrator)).resolves.toEqual([]);
    await expect(services.records.list(administrator, 'sys_users')).resolves.toEqual([]);
    await expect(services.auth.authenticate('unknown')).resolves.toBeUndefined();
    expect(services.users).toBeDefined();
    expect(services.roles).toBeDefined();
    await services.close();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('keeps what only the administrator may do from a user', async () => {
    const { definitions, changes, users, roles } = createServices(adapter);
    const user = { userId: 1 };
    const refused = { code: 'forbidden' };

    await expect(definitions.listTables(user)).rejects.toMatchObject(refused);
    await expect(changes.plan(user, [])).rejects.toMatchObject(refused);
    await expect(users.createUser(user, {})).rejects.toMatchObject(refused);
    await expect(roles.createRole(user, {})).rejects.toMatchObject(refused);
  });

  it('asks every caller who they are', () => {
    const { records } = createServices(adapter);
    // Only the typecheck reads this: a call without a caller must not compile.
    const forgotten = () =>
      // @ts-expect-error -- the caller is missing
      records.list('sys_users');
    expect(forgotten).toBeTypeOf('function');
  });
});
