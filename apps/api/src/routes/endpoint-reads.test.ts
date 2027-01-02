// Endpoints are what the public calls most, so what one call costs is kept in view.
import { createPostgresAdapter } from '@web-app/adapter-postgres';
import { createScratchDatabase } from '@web-app/adapter-postgres/testing';
import { administrator, anonymous } from '@web-app/access';
import type { Adapter } from '@web-app/database';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServices, type Services } from '../services.ts';

const url = process.env['DATABASE_URL'];

/** Making and dropping a database waits for the disk. */
const HOOK_TIMEOUT = 30_000;

// Needs a real PostgreSQL.
describe.skipIf(url === undefined)('an endpoint', () => {
  const ann = { userId: 1 };
  const shown = { fields: ['title'] };
  let read: string[];
  let services: Services;
  /** Another process on the same database. */
  let other: Services;
  let database: { url: string; drop: () => Promise<void> };

  beforeAll(async () => {
    database = await createScratchDatabase(url ?? '');
    const adapter = createPostgresAdapter(database.url);
    await adapter.migrate();
    read = [];
    const counting: Adapter = {
      ...adapter,
      revision: () => {
        read.push('revision');
        return adapter.revision();
      },
      readSchema: (work) => {
        read.push('schema');
        return adapter.readSchema(work);
      },
      readRecords: (work) => {
        read.push('records');
        return adapter.readRecords(work);
      },
    };
    services = createServices(counting);
    other = createServices(createPostgresAdapter(database.url));
    const { changes, records, endpoints } = services;
    await changes.apply(
      administrator,
      await changes.plan(administrator, [
        {
          kind: 'create_table',
          table: 'post',
          columns: [{ name: 'title', type: 'string', is_nullable: false }],
        },
      ]),
    );
    await records.create(administrator, 'post', [{ title: 'first' }]);
    await endpoints.create(administrator, { name: 'posts', table: 'post' });
    await endpoints.setMethod(administrator, 'posts', 'get', { is_public: true, ...shown });
  }, HOOK_TIMEOUT);

  afterAll(async () => {
    await Promise.all([services.close(), other.close()]);
    await database.drop();
  }, HOOK_TIMEOUT);

  const list = async () => {
    const call = await services.endpoints.resolve('posts', 'get', anonymous);
    return (await call?.list({}))?.records;
  };

  it('reads its definition once, then only the revision and the records', async () => {
    await expect(list()).resolves.toMatchObject([{ title: 'first' }]);
    read.length = 0;
    await expect(list()).resolves.toMatchObject([{ title: 'first' }]);
    expect(read).toEqual(['revision', 'records']);
  });

  it('is closed at once when another process closes it', async () => {
    await expect(list()).resolves.toHaveLength(1);
    await other.endpoints.removeMethod(administrator, 'posts', 'get');
    await expect(list()).resolves.toBeUndefined();
    await other.endpoints.setMethod(administrator, 'posts', 'get', { is_public: true, ...shown });
    await expect(list()).resolves.toHaveLength(1);
  });

  it('follows a field that another process renames', async () => {
    await expect(list()).resolves.toMatchObject([{ title: 'first' }]);
    const rename = async (column: string, to: string) => {
      const change = { kind: 'rename_column', table: 'post', column, to } as const;
      await other.changes.apply(administrator, await other.changes.plan(administrator, [change]));
    };
    await rename('title', 'name');
    await expect(list()).resolves.toMatchObject([{ name: 'first' }]);
    await rename('name', 'title');
    await expect(list()).resolves.toMatchObject([{ title: 'first' }]);
  });

  it('and a table are refused at once to a user whose role another process changed', async () => {
    const { users, roles, endpoints, records } = services;
    await users.createUser(administrator, { email: 'ann@example.test', password: 'long enough' });
    const reader = await roles.createRole(administrator, { name: 'reader' });
    const nobody = await roles.createRole(administrator, { name: 'nobody' });
    await roles.assignRole(administrator, ann.userId, { roleId: reader });
    await roles.grant(administrator, reader, 'post', 'read', {});
    const limited = { is_public: false, roles: [reader], ...shown };
    await endpoints.setMethod(administrator, 'posts', 'get', limited);
    const both = () =>
      Promise.allSettled([endpoints.resolve('posts', 'get', ann), records.list(ann, 'post')]).then(
        (outcomes) => outcomes.map(({ status }) => status),
      );
    await expect(both()).resolves.toEqual(['fulfilled', 'fulfilled']);

    await other.roles.assignRole(administrator, ann.userId, { roleId: nobody });
    await expect(both()).resolves.toEqual(['rejected', 'rejected']);
    await other.roles.assignRole(administrator, ann.userId, { roleId: reader });
    await expect(both()).resolves.toEqual(['fulfilled', 'fulfilled']);

    await other.roles.revokeGrant(administrator, reader, 'post', 'read');
    await expect(both()).resolves.toEqual(['fulfilled', 'rejected']);
    await other.roles.grant(administrator, reader, 'post', 'read', {});
    await expect(both()).resolves.toEqual(['fulfilled', 'fulfilled']);
  });
});
