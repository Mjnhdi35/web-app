// What the public reads is kept until it changes, whoever changes it and wherever.
import { createPostgresAdapter } from '@web-app/adapter-postgres';
import { createScratchDatabase } from '@web-app/adapter-postgres/testing';
import { administrator, anonymous } from '@web-app/access';
import { MemoryCache } from '@web-app/cache';
import type { Adapter, RecordId } from '@web-app/database';
import type { Module } from '@web-app/kernel';
import { ModelService } from '@web-app/records';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createServices, type ServiceOptions, type Services } from '../services.ts';

const url = process.env['DATABASE_URL'];

/** Making and dropping a database waits for the disk. */
const HOOK_TIMEOUT = 30_000;

const column = (name: string) => ({ name, type: 'string', is_nullable: true }) as const;
const reference = (table: string, target: string, onDelete: 'cascade' | 'set_null') =>
  ({
    kind: 'add_reference',
    table,
    name: target,
    target,
    is_nullable: true,
    onDelete,
  }) as const;

// Needs a real PostgreSQL.
describe.skipIf(url === undefined)('public answers', () => {
  let reads: number;
  let database: { url: string; drop: () => Promise<void> };
  const adapters: Adapter[] = [];
  let counting: Adapter;
  let options: ServiceOptions;
  let services: Services;
  /** Another process that shares the store of answers. */
  let other: Services;
  let ids: { readonly author: RecordId; readonly post: RecordId; readonly comment: RecordId };

  const first = async (table: string, record: object) => {
    const [id] = await services.records.create(administrator, table, [record]);
    if (id === undefined) throw new Error('no id');
    return id;
  };

  beforeAll(async () => {
    database = await createScratchDatabase(url ?? '');
    const one = createPostgresAdapter(database.url);
    adapters.push(one, createPostgresAdapter(database.url));
    await one.migrate();
    counting = {
      ...one,
      readRecords: (work) => {
        reads += 1;
        return one.readRecords(work);
      },
    };
    const { changes, endpoints } = createServices(one);
    await changes.apply(
      administrator,
      await changes.plan(administrator, [
        { kind: 'create_table', table: 'author', columns: [column('name')] },
        { kind: 'create_table', table: 'post', columns: [column('title')] },
        { kind: 'create_table', table: 'comment', columns: [column('text')] },
        reference('post', 'author', 'cascade'),
        reference('comment', 'post', 'set_null'),
      ]),
    );
    for (const name of ['post', 'comment']) {
      await endpoints.create(administrator, { name, table: name });
    }
  }, HOOK_TIMEOUT);

  afterAll(async () => {
    for (const adapter of adapters) await adapter.close();
    await database.drop();
  }, HOOK_TIMEOUT);

  beforeEach(async () => {
    const [, second] = adapters;
    if (second === undefined) throw new Error('no second adapter');
    options = { sessionDays: 7, keeping: { cache: new MemoryCache(), seconds: 60 } };
    services = createServices(counting, options);
    other = createServices(second, options);
    const { records, endpoints } = services;
    for (const table of ['comment', 'post', 'author']) {
      const found = await records.list(administrator, table);
      const old = found.map(({ id }) => Number(id));
      if (old.length > 0) await records.delete(administrator, table, { ids: old });
    }
    const author = await first('author', { name: 'ann' });
    const post = await first('post', { title: 'first', author_id: author });
    ids = { author, post, comment: await first('comment', { text: 'good', post_id: post }) };
    for (const [name, fields] of [
      ['post', ['title']],
      ['comment', ['text', 'post_id']],
    ] as const) {
      await endpoints.setMethod(administrator, name, 'get', { is_public: true, fields });
    }
    reads = 0;
  });

  const list = async (name = 'post', from = services) => {
    const call = await from.endpoints.resolve(name, 'get', anonymous);
    return (await call?.list({}))?.records;
  };

  it('are read once, and the same the second time', async () => {
    const answer = [{ id: ids.post, title: 'first' }];
    await expect(list()).resolves.toEqual(answer);
    await expect(list()).resolves.toEqual(answer);
    expect(reads).toBe(1);
  });

  it('are made once for a hundred that ask together', async () => {
    await Promise.all(Array.from({ length: 100 }, () => list()));
    expect(reads).toBe(1);
  });

  it('are kept apart by what was asked', async () => {
    const call = await services.endpoints.resolve('post', 'get', anonymous);
    await expect(call?.list({ limit: 1, offset: 0 })).resolves.toHaveProperty('records.length', 1);
    await expect(call?.list({ limit: 1, offset: 1 })).resolves.toHaveProperty('records.length', 0);
    await expect(call?.get(ids.post)).resolves.toEqual({ id: ids.post, title: 'first' });
    await expect(list('comment')).resolves.toEqual([
      { id: ids.comment, text: 'good', post_id: ids.post },
    ]);
  });

  it('change with a record that another process creates, updates or deletes', async () => {
    await list();
    const added = await other.records.create(administrator, 'post', [{ title: 'second' }]);
    await expect(list()).resolves.toHaveLength(2);
    await other.records.update(administrator, 'post', { ids: [ids.post] }, { title: 'changed' });
    await expect(list()).resolves.toMatchObject([{ title: 'changed' }, { title: 'second' }]);
    await other.records.delete(administrator, 'post', { ids: added });
    await expect(list()).resolves.toHaveLength(1);
  });

  it('change with what the database itself changes after a delete', async () => {
    await Promise.all([list(), list('comment')]);
    await other.records.delete(administrator, 'author', { ids: [ids.author] });
    await expect(list()).resolves.toEqual([]);
    await expect(list('comment')).resolves.toMatchObject([{ post_id: null }]);
  });

  it('end when the endpoint is closed or shows other fields', async () => {
    await list();
    const method = { is_public: true, fields: ['author_id'] };
    await other.endpoints.setMethod(administrator, 'post', 'get', method);
    await expect(list()).resolves.toEqual([{ id: ids.post, author_id: ids.author }]);
    await other.endpoints.removeMethod(administrator, 'post', 'get');
    await expect(list()).resolves.toBeUndefined();
  });

  it('are not kept for who says who it is', async () => {
    for (let time = 1; time <= 2; time += 1) {
      const call = await services.endpoints.resolve('post', 'get', administrator);
      await call?.list({});
      expect(reads).toBe(time);
    }
  });

  it('are not kept when there is no record', async () => {
    const call = await services.endpoints.resolve('post', 'get', anonymous);
    const next = Number(ids.post) + 1;
    await expect(call?.get(next)).rejects.toMatchObject({ code: 'not_found' });
    await first('post', { title: 'second' });
    await expect(call?.get(next)).resolves.toMatchObject({ title: 'second' });
  });

  it('are not kept when code of the owner makes them', async () => {
    class Posts extends ModelService {}
    const posts: Module = {
      name: 'posts',
      register(registry) {
        registry.model('post', Posts);
      },
    };
    const own = createServices(counting, { ...options, modules: [posts] });
    // Modules register when the program starts, which this one never stops.
    await own.start();
    reads = 0;
    await list('post', own);
    await list('post', own);
    expect(reads).toBe(2);
  });

  it('that cannot be read back are made again', async () => {
    const broken = new MemoryCache();
    broken.get = () => Promise.resolve('{"records":');
    const own = createServices(counting, {
      sessionDays: 7,
      keeping: { cache: broken, seconds: 60 },
    });
    await expect(list('post', own)).resolves.toHaveLength(1);
  });
});
