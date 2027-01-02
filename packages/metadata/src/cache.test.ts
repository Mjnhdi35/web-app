import { describe, expect, it } from 'vitest';
import type { TableDefinition } from '@web-app/model';
import { createDefinitionCache } from './cache.ts';

/** Stands for the database that several instances share. */
function store() {
  const tables = new Map<string, TableDefinition>();
  const loads: string[] = [];
  let revision = 1;
  const put = (name: string) => {
    revision += 1;
    tables.set(name, { name, columns: [], constraints: [], indexes: [], relations: [] });
  };
  return {
    put,
    loads,
    remove: (name: string) => {
      revision += 1;
      tables.delete(name);
    },
    revision: () => Promise.resolve(revision),
    loadTable: (name: string) => {
      loads.push(name);
      return Promise.resolve(tables.get(name));
    },
  };
}

function clock() {
  let time = 0;
  return { now: () => time, pass: (ms: number) => (time += ms) };
}

describe('definition cache', () => {
  it('loads only the table that was asked for, once', async () => {
    const database = store();
    database.put('a');
    database.put('b');
    const cache = createDefinitionCache(database);
    await cache.get('a');
    await cache.get('a');
    expect(database.loads).toEqual(['a']);
  });

  it('shows a second instance a change within 5 seconds', async () => {
    const database = store();
    const time = clock();
    database.put('a');
    const second = createDefinitionCache(database, { now: time.now });
    const before = await second.get('a');

    database.put('a');
    time.pass(5000);
    await expect(second.get('a')).resolves.not.toBe(before);
    expect(database.loads).toEqual(['a', 'a']);
  });

  it('keeps a definition while the revision is the same', async () => {
    const database = store();
    const time = clock();
    database.put('a');
    const cache = createDefinitionCache(database, { now: time.now });
    const before = await cache.get('a');
    time.pass(60_000);
    await expect(cache.get('a')).resolves.toBe(before);
    expect(database.loads).toEqual(['a']);
  });

  it('forgets a deleted table, and does not remember a missing one', async () => {
    const database = store();
    const time = clock();
    database.put('a');
    const cache = createDefinitionCache(database, { now: time.now });
    await cache.get('a');
    database.remove('a');
    time.pass(5000);
    await expect(cache.get('a')).resolves.toBeUndefined();
    database.put('a');
    await expect(cache.get('a')).resolves.toMatchObject({ name: 'a' });
  });

  it('answers nothing older than a revision that was asked for', async () => {
    const database = store();
    database.put('a');
    const cache = createDefinitionCache(database);
    const before = await cache.get('a');
    database.put('a');
    await expect(cache.get('a')).resolves.toBe(before);
    await cache.revision();
    await expect(cache.get('a')).resolves.not.toBe(before);
  });

  it('loads a table once for a hundred requests that miss it together', async () => {
    const database = store();
    database.put('a');
    const cache = createDefinitionCache(database);
    const found = await Promise.all(Array.from({ length: 100 }, () => cache.get('a')));
    expect(new Set(found).size).toBe(1);
    expect(database.loads).toEqual(['a']);
  });

  it('asks again after a load that failed', async () => {
    const database = store();
    database.put('a');
    let failing = true;
    const cache = createDefinitionCache({
      ...database,
      loadTable: (name) =>
        failing ? Promise.reject(new Error('no connection')) : database.loadTable(name),
    });
    await expect(cache.get('a')).rejects.toThrow('no connection');
    failing = false;
    await expect(cache.get('a')).resolves.toMatchObject({ name: 'a' });
  });

  it('neither joins nor keeps a load that began before it was cleared', async () => {
    const database = store();
    database.put('a');
    const begun = Promise.withResolvers<undefined>();
    const held = Promise.withResolvers<undefined>();
    let first = true;
    const cache = createDefinitionCache({
      ...database,
      loadTable: async (name) => {
        const loaded = await database.loadTable(name);
        if (first) {
          first = false;
          begun.resolve(undefined);
          await held.promise;
        }
        return loaded;
      },
    });
    const early = cache.get('a');
    await begun.promise;
    database.put('a');
    cache.clear();
    const fresh = await cache.get('a');
    held.resolve(undefined);

    expect(await early).not.toBe(fresh);
    await expect(cache.get('a')).resolves.toBe(fresh);
  });

  it('drops the table used longest ago when it is full', async () => {
    const database = store();
    for (const name of ['a', 'b', 'c']) database.put(name);
    const cache = createDefinitionCache(database, { maxTables: 2 });
    for (const name of ['a', 'b', 'a', 'c', 'a', 'b']) await cache.get(name);
    expect(database.loads).toEqual(['a', 'b', 'c', 'b']);
  });
});
