import type { Knex } from 'knex';
import { addJobs } from './add-jobs.ts';
import { addRecordTimes } from './add-record-times.ts';
import { addRevision } from './add-revision.ts';
import { addSignInAttempts } from './add-sign-in-attempts.ts';
import { addTableIdType } from './add-table-id-type.ts';
import { addTableLabels } from './add-table-labels.ts';
import { addWriteKeys } from './add-write-keys.ts';
import { createBaseline } from './baseline.ts';
import { mergeFieldOptions } from './merge-field-options.ts';
import { relateSchemaChanges } from './relate-schema-changes.ts';
import { renameBooleanColumns } from './rename-boolean-columns.ts';
import { renameHistoryTables } from './rename-history-tables.ts';
import { renameTokenAndLinkTables } from './rename-token-link-tables.ts';

export interface Migration {
  readonly name: string;
  readonly up: (db: Knex) => Promise<void>;
}

/**
 * Applied in this order. A released migration is never changed. A change to `bootstrap.json`
 * in the core is a new migration here, which writes its own DDL and records with the names
 * spelled out: the core that runs it is newer than the one it was written for.
 */
export const migrations: readonly Migration[] = [
  { name: '001-baseline', up: createBaseline },
  { name: '002-schema-history-names', up: renameHistoryTables },
  { name: '003-boolean-column-names', up: renameBooleanColumns },
  { name: '004-field-options', up: mergeFieldOptions },
  { name: '005-token-and-link-names', up: renameTokenAndLinkTables },
  { name: '006-schema-change-relations', up: relateSchemaChanges },
  { name: '007-record-times', up: addRecordTimes },
  { name: '008-table-labels', up: addTableLabels },
  { name: '009-table-id-type', up: addTableIdType },
  { name: '010-sign-in-attempts', up: addSignInAttempts },
  { name: '011-write-keys', up: addWriteKeys },
  { name: '012-jobs', up: addJobs },
  { name: '013-revision', up: addRevision },
];

const HISTORY = 'sys_migrations';

/** The first migration of the unreleased chain that the baseline replaced. Nothing converts it. */
async function refuseOlderModel(db: Knex): Promise<void> {
  if (!(await db.schema.hasTable(HISTORY))) return;
  const first: unknown = await db(HISTORY).where({ name: '001-system-tables' }).first('name');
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
