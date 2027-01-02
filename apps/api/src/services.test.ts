import { createPostgresAdapter } from '@web-app/adapter-postgres';
import { createSandbox, createScratchDatabase } from '@web-app/adapter-postgres/testing';
import { ValidationError } from '@web-app/model';
import type { Adapter } from '@web-app/database';
import { administrator } from '@web-app/access';
import type { Module } from '@web-app/kernel';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createServices } from './services.ts';

const url = process.env['DATABASE_URL'];

// Creating or dropping a database makes PostgreSQL checkpoint to disk, which on a busy machine
// takes longer than the default 10 seconds of a hook.
const DATABASE_HOOK_TIMEOUT = 30_000;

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

// An empty database of its own, so that nothing is migrated yet.
describe.skipIf(url === undefined)('start', () => {
  let database: { url: string; drop: () => Promise<void> };

  beforeAll(async () => {
    database = await createScratchDatabase(url ?? '');
  }, DATABASE_HOOK_TIMEOUT);
  afterAll(async () => {
    await database.drop();
  }, DATABASE_HOOK_TIMEOUT);

  it('refuses a database that lacks a migration, and creates nothing in it', async () => {
    const services = createServices(createPostgresAdapter(database.url));

    await expect(services.start()).rejects.toThrow('001-baseline');

    const adapter = createPostgresAdapter(database.url);
    await expect(adapter.pendingMigrations()).resolves.toHaveLength(13);
    await adapter.close();
  });

  it('starts once the database is migrated', async () => {
    const adapter = createPostgresAdapter(database.url);
    await adapter.migrate();
    await expect(adapter.pendingMigrations()).resolves.toEqual([]);
    const services = createServices(adapter);

    await expect(services.start()).resolves.toBeUndefined();
    await services.close();
  });
});

// Each test needs a database that nothing has migrated.
describe.skipIf(url === undefined)('start with autoMigrate', () => {
  let database: { url: string; drop: () => Promise<void> };

  beforeEach(async () => {
    database = await createScratchDatabase(url ?? '');
  }, DATABASE_HOOK_TIMEOUT);
  afterEach(async () => {
    await database.drop();
  }, DATABASE_HOOK_TIMEOUT);

  const services = (log: (line: string) => void = () => undefined) =>
    createServices(createPostgresAdapter(database.url), {
      sessionDays: 7,
      autoMigrate: true,
      log,
    });

  it('creates the system tables of an empty database, and says so', async () => {
    const log = vi.fn();
    const own = services(log);

    await own.start();

    expect(log).toHaveBeenCalledWith(
      'applied: 001-baseline, 002-schema-history-names, 003-boolean-column-names, 004-field-options, 005-token-and-link-names, 006-schema-change-relations, 007-record-times, 008-table-labels, 009-table-id-type, 010-sign-in-attempts, 011-write-keys, 012-jobs, 013-revision',
    );
    await expect(own.definitions.getTable(administrator, 'sys_users')).resolves.toBeDefined();
    await own.close();
  });

  it('migrates once when two instances start together', async () => {
    const log = vi.fn();
    const both = [services(log), services(log)];

    await Promise.all(both.map((own) => own.start()));

    expect(log.mock.calls).toEqual([
      [
        'applied: 001-baseline, 002-schema-history-names, 003-boolean-column-names, 004-field-options, 005-token-and-link-names, 006-schema-change-relations, 007-record-times, 008-table-labels, 009-table-id-type, 010-sign-in-attempts, 011-write-keys, 012-jobs, 013-revision',
      ],
    ]);
    await Promise.all(both.map((own) => own.close()));
  });
});

// Needs a real PostgreSQL.
describe.skipIf(url === undefined)('hooks a module registers', () => {
  let adapter: Adapter;
  let discard: () => Promise<void>;

  beforeEach(async () => {
    ({ adapter, discard } = await createSandbox(url ?? ''));
  });
  afterEach(async () => {
    await discard();
  });

  const notes: Module = {
    name: 'notes',
    register: (registry) => {
      registry.hooks('note', {
        beforeCreate: ({ values }) => ({ ...values, title: String(values?.['title']).trim() }),
        afterCreate: ({ values }) => {
          if (values?.['title'] === '') throw new ValidationError([], 'a note needs a title');
        },
      });
    },
  };

  async function started() {
    const services = createServices(adapter, { sessionDays: 7, modules: [notes] });
    await services.start();
    const columns = [{ name: 'title', type: 'string', is_nullable: false }] as const;
    const plan = await services.changes.plan(administrator, [
      { kind: 'create_table', table: 'note', columns: [...columns] },
    ]);
    await services.changes.apply(administrator, plan);
    return services;
  }

  it('changes what is written, and undoes all of a write it refuses', async () => {
    const { records } = await started();

    await records.create(administrator, 'note', [{ title: '  tea  ' }]);
    await expect(
      records.create(administrator, 'note', [{ title: 'cup' }, { title: '   ' }]),
    ).rejects.toThrow('a note needs a title');

    await expect(records.list(administrator, 'note')).resolves.toEqual([{ id: 1, title: 'tea' }]);
  });
});
