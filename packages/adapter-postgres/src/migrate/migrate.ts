import { readFile } from 'node:fs/promises';
import { FIELDS, parseSchema, TABLES } from '@web-app/core';
import type { Knex } from 'knex';
import { addAdministratorRole } from './add-administrator-role.ts';
import { addBounds } from './add-bounds.ts';
import { addContentFields } from './add-content-fields.ts';
import { addFloat } from './add-float.ts';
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
      await addSystemTables(db, existing, await recordsOf('002-users'));
    },
  },
  {
    name: '003-roles',
    up: async (db) => {
      const existing = merge(await recordsOf('001-system-tables'), await recordsOf('002-users'));
      await addSystemTables(db, existing, await recordsOf('003-roles'));
    },
  },
  { name: '004-field-bounds', up: addBounds },
  { name: '005-float', up: addFloat },
  { name: '006-administrator-role', up: addAdministratorRole },
  { name: '007-content-fields', up: addContentFields },
  {
    name: '008-endpoints',
    up: async (db) => {
      let existing = await recordsOf('001-system-tables');
      for (const earlier of ['002-users', '003-roles']) {
        existing = merge(existing, await recordsOf(earlier));
      }
      await addSystemTables(db, existing, await recordsOf('008-endpoints'));
    },
  },
];

const HISTORY = 'sys_migrations';

/**
 * Unreleased versions wrote other tables under the same migration names, so the history
 * alone would call such a database current. Nothing converts it.
 */
async function refuseOlderModel(db: Knex): Promise<void> {
  if (!(await db.schema.hasTable(HISTORY)) || !(await db.schema.hasTable(TABLES))) return;
  if (await db.schema.hasTable(FIELDS)) return;
  const first: unknown = await db(HISTORY).where({ name: migrations[0]?.name }).first('name');
  if (first === undefined) return;
  throw new Error(
    'the database was made by an older, unreleased version and cannot be upgraded; use a new database',
  );
}

/** Asks without Knex's migrator, which creates its tables even to list them. */
export async function pendingMigrations(
  db: Knex,
  all: readonly Migration[] = migrations,
): Promise<string[]> {
  await refuseOlderModel(db);
  const applied: unknown[] = (await db.schema.hasTable(HISTORY))
    ? await db(HISTORY).pluck('name')
    : [];
  return all.map((migration) => migration.name).filter((name) => !applied.includes(name));
}

/** Runs what has not run yet and returns the names. Knex locks out a second run. */
export async function migrate(db: Knex, all: readonly Migration[] = migrations): Promise<string[]> {
  await refuseOlderModel(db);
  const result: unknown = await db.migrate.latest({
    tableName: HISTORY,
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
