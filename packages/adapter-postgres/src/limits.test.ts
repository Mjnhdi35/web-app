// Limits, lost connections and collisions, on connections of their own.
import knex, { type Knex } from 'knex';
import { equals, type TableDefinition } from '@web-app/model';
import type { Adapter } from '@web-app/database';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createPostgresAdapter } from './index.ts';
import { createScratchDatabase } from './testing/testing.ts';

const url = process.env['DATABASE_URL'];
const HOOK_TIMEOUT = 30_000;

// Needs a real PostgreSQL.
describe.skipIf(url === undefined)('an adapter with limits', () => {
  let database: { url: string; drop: () => Promise<void> };
  let adapter: Adapter;
  let other: Knex;
  let roles: TableDefinition;

  beforeAll(async () => {
    database = await createScratchDatabase(url ?? '');
    other = knex({ client: 'pg', connection: database.url });
    adapter = createPostgresAdapter(database.url, { pool: 2, statementSeconds: 1 });
    await adapter.migrate();
    const loaded = await adapter.loadTable('sys_roles');
    if (loaded === undefined) throw new Error('sys_roles is missing');
    roles = loaded.definition;
    await other('sys_roles').insert(['a', 'b'].map((name) => ({ name, is_administrator: false })));
  }, HOOK_TIMEOUT);
  afterAll(async () => {
    await adapter.close();
    await other.destroy();
    await database.drop();
  }, HOOK_TIMEOUT);

  const rename = (name: string, description: string) =>
    adapter.writeRecords((writer) => writer.update(roles, equals('name', name), { description }));

  it('stops a statement that takes too long, and works on afterwards', async () => {
    const holder = await other.transaction();
    await holder('sys_roles').where({ name: 'a' }).update({ description: 'held' });
    await expect(rename('a', 'late')).rejects.toMatchObject({ kind: 'timeout' });
    await holder.rollback();
    await expect(rename('a', 'in time')).resolves.toHaveLength(1);
  });

  it('lets a schema change take longer', async () => {
    const holder = await other.transaction();
    await holder.raw('lock table sys_fields in access exclusive mode');
    const change = adapter.changeSchema((writer) => writer.find('sys_fields', { table_id: 1 }));
    setTimeout(() => void holder.rollback(), 1500);
    await expect(change).resolves.toBeDefined();
  });

  it('runs a write again when it met another one in a deadlock', async () => {
    let runs = 0;
    let arrived = 0;
    let release: () => void = () => undefined;
    const both = new Promise<void>((resolve) => (release = resolve));
    const crossing = (first: string, second: string) =>
      adapter.writeRecords(async (writer) => {
        runs += 1;
        await writer.update(roles, equals('name', first), { description: first });
        arrived += 1;
        if (arrived === 2) release();
        await both;
        return writer.update(roles, equals('name', second), { description: first });
      });

    // PostgreSQL looks for a deadlock after a second, which the limit of a statement must outlast.
    await other.raw('alter database ?? set deadlock_timeout = 100', [
      new URL(database.url).pathname.slice(1),
    ]);
    await expect(Promise.all([crossing('a', 'b'), crossing('b', 'a')])).resolves.toHaveLength(2);
    expect(runs).toBe(3);
  });

  it('comes back after the database has closed its connections', async () => {
    await other.raw(
      'select pg_terminate_backend(pid) from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid()',
    );
    await vi.waitFor(() => adapter.tableVersion('sys_roles'), { timeout: 2000 });
  });

  it('refuses when no connection becomes free', { timeout: 10_000 }, async () => {
    let release: () => void = () => undefined;
    const end = new Promise<void>((resolve) => (release = resolve));
    const holding = [1, 2].map(() => adapter.readRecords(() => end));
    await expect(adapter.tableVersion('sys_roles')).rejects.toMatchObject({ kind: 'unavailable' });
    release();
    await Promise.all(holding);
  });
});
