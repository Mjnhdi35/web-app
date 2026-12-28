import { readFile } from 'node:fs/promises';
import { parseSchema, TABLES } from '@web-app/core';
import type { Knex } from 'knex';
import { addSystemTables, type Records } from './add-system-tables.ts';
import { createSystemTables } from '../schema/create-tables.ts';

export interface Migration {
  readonly name: string;
  readonly up: (db: Knex) => Promise<void>;
}

/**
 * Applied in this order. A released migration is never changed: a change to
 * `bootstrap.json` in the core is a new migration here.
 */
// Frozen copies: the current model in the core moves on, these do not.
async function recordsOf(name: string): Promise<Records> {
  const file = new URL(`../../migrations/${name}.json`, import.meta.url);
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- `parseSchema` checks it
  return JSON.parse(await readFile(file, 'utf8')) as Records;
}

function merge(existing: Records, added: Records): Records {
  return Object.fromEntries(
    Object.keys({ ...existing, ...added }).map((key) => [
      key,
      [...(existing[key] ?? []), ...(added[key] ?? [])],
    ]),
  );
}

export const migrations: readonly Migration[] = [
  {
    name: '001-system-tables',
    up: async (db) => {
      if (await db.schema.hasTable(TABLES)) {
        throw new Error(
          `${TABLES} exists but was not created by a migration; use an empty database`,
        );
      }
      await createSystemTables(db, parseSchema(await recordsOf('001-system-tables')));
    },
  },
  {
    name: '002-users',
    up: async (db) => {
      const existing = await recordsOf('001-system-tables');
      const added = await recordsOf('002-users');
      await addSystemTables(db, parseSchema(merge(existing, added)), existing, added);
    },
  },
  {
    name: '003-roles',
    up: async (db) => {
      const existing = merge(await recordsOf('001-system-tables'), await recordsOf('002-users'));
      const added = await recordsOf('003-roles');
      await addSystemTables(db, parseSchema(merge(existing, added)), existing, added);
    },
  },
];

/** Runs what has not run yet and returns the names. Knex locks out a second run. */
export async function migrate(db: Knex, all: readonly Migration[] = migrations): Promise<string[]> {
  const result: unknown = await db.migrate.latest({
    tableName: 'sys_migrations',
    migrationSource: {
      getMigrations: () => Promise.resolve([...all]),
      getMigrationName: (migration: Migration) => migration.name,
      getMigration: (migration: Migration) =>
        Promise.resolve({
          up: migration.up,
          down: () => Promise.reject(new Error('migrations only go forward; restore a backup')),
        }),
    },
  });
  // Knex answers [batch number, names].
  const names: unknown = Array.isArray(result) ? result[1] : undefined;
  if (!Array.isArray(names) || !names.every((name) => typeof name === 'string')) {
    throw new Error('unexpected answer from the migrator');
  }
  return names;
}
