import { readFile } from 'node:fs/promises';
import { parseSchema, TABLES } from '@web-app/core';
import type { Knex } from 'knex';
import { createSystemTables } from './bootstrap.ts';

export interface Migration {
  readonly name: string;
  readonly up: (db: Knex) => Promise<void>;
}

/**
 * Applied in this order. A released migration is never changed: a change to
 * `bootstrap.json` in the core is a new migration here.
 */
export const migrations: readonly Migration[] = [
  {
    name: '001-system-tables',
    up: async (db) => {
      if (await db.schema.hasTable(TABLES)) {
        throw new Error(
          `${TABLES} exists but was not created by a migration; use an empty database`,
        );
      }
      // A frozen copy: the current model in the core moves on, this one does not.
      const file = new URL('../migrations/001-system-tables.json', import.meta.url);
      await createSystemTables(db, parseSchema(JSON.parse(await readFile(file, 'utf8'))));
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
