import { describe, expect, it } from 'vitest';
import type { LoadedTable } from './adapter.ts';
import { createDefinitionCache } from './definition-cache.ts';

/** Stands for the database that several instances share. */
function store() {
  const tables = new Map<string, LoadedTable>();
  const loads: string[] = [];
  const put = (name: string, version: string) => {
    tables.set(name, {
      version,
      definition: { name, columns: [], constraints: [], indexes: [], relations: [] },
    });
  };
  return {
    put,
    loads,
    remove: (name: string) => tables.delete(name),
    tableVersion: (name: string) => Promise.resolve(tables.get(name)?.version),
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
    database.put('a', '1:0');
    database.put('b', '2:0');
    const cache = createDefinitionCache(database);
    await cache.get('a');
    await cache.get('a');
    expect(database.loads).toEqual(['a']);
  });

  it('shows a second instance a change within 5 seconds', async () => {
    const database = store();
    const time = clock();
    database.put('a', '1:0');
    const second = createDefinitionCache(database, { now: time.now });
    const before = await second.get('a');

    database.put('a', '1:1');
    time.pass(5000);
    await expect(second.get('a')).resolves.not.toBe(before);
    expect(database.loads).toEqual(['a', 'a']);
  });

  it('keeps a definition while its version is the same', async () => {
    const database = store();
    const time = clock();
    database.put('a', '1:0');
    const cache = createDefinitionCache(database, { now: time.now });
    const before = await cache.get('a');
    time.pass(60_000);
    await expect(cache.get('a')).resolves.toBe(before);
    expect(database.loads).toEqual(['a']);
  });

  it('forgets a deleted table, and does not remember a missing one', async () => {
    const database = store();
    const time = clock();
    database.put('a', '1:0');
    const cache = createDefinitionCache(database, { now: time.now });
    await cache.get('a');
    database.remove('a');
    time.pass(5000);
    await expect(cache.get('a')).resolves.toBeUndefined();
    database.put('a', '3:0');
    await expect(cache.get('a')).resolves.toMatchObject({ name: 'a' });
  });

  it('drops the table used longest ago when it is full', async () => {
    const database = store();
    for (const name of ['a', 'b', 'c']) database.put(name, '1:0');
    const cache = createDefinitionCache(database, { maxTables: 2 });
    for (const name of ['a', 'b', 'a', 'c', 'a', 'b']) await cache.get(name);
    expect(database.loads).toEqual(['a', 'b', 'c', 'b']);
  });
});
