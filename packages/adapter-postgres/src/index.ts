import { AdapterError } from '@web-app/model';
import type {
  Adapter,
  RecordReader,
  RecordWriter,
  SchemaReader,
  SchemaWriter,
} from '@web-app/database';
import knex, { type Knex } from 'knex';
import { toAdapterError } from './errors.ts';
import { transactionsOf } from './transactions.ts';
import { loadTable, tableVersion } from './schema/load-table.ts';
import { migrate, pendingMigrations } from './migrate/migrate.ts';
import { recordReader, recordWriter } from './records/records.ts';
import { schemaReader, schemaWriter } from './schema/operations.ts';

/** One key for the whole database, so that only one schema change runs at a time. */
const LOCK = `select pg_try_advisory_xact_lock(hashtext('web-app schema change')) as taken`;

/**
 * Instances that start together take turns. It is held by a transaction, so one that dies
 * while migrating leaves neither the lock nor half a migration behind.
 */
const MIGRATION_LOCK = `select pg_advisory_xact_lock(hashtext('web-app migration'))`;

/** For work that may rightly take long: a large table that is rewritten or checked. */
const NO_TIME_LIMIT = 'set local statement_timeout = 0';

/** A connection that is not free, or not made, after this time is given up. */
const CONNECTION_WAIT_MS = 5000;

/** The adapter over an existing Knex connection or transaction. */
export function adapterFor(db: Knex, pool?: number): Adapter {
  const snapshot: Knex.TransactionConfig = db.isTransaction
    ? {}
    : { isolationLevel: 'repeatable read', readOnly: true };

  const { run, repeated } = transactionsOf(db, pool);

  return {
    capabilities: {
      transactions: true,
      transactionalSchemaChanges: true,
      joins: true,
      skipsHeldRecords: true,
    },
    migrate: () =>
      db.transaction(async (trx) => {
        await trx.raw(NO_TIME_LIMIT);
        await trx.raw(MIGRATION_LOCK);
        return migrate(trx);
      }),
    pendingMigrations: async () => {
      try {
        return await pendingMigrations(db);
      } catch (error) {
        throw toAdapterError(error);
      }
    },
    loadTable: (name) =>
      run(async (trx) => {
        const version = await tableVersion(trx, name);
        if (version === undefined) return undefined;
        const definition = await loadTable(trx, name);
        return definition === undefined ? undefined : { definition, version };
      }, snapshot),
    // No transaction of its own: this is asked often and reads one row.
    tableVersion: async (name) => {
      try {
        return await tableVersion(db, name);
      } catch (error) {
        throw toAdapterError(error);
      }
    },
    readSchema: <T>(work: (reader: SchemaReader) => Promise<T>) =>
      run((trx) => work(schemaReader(trx)), snapshot),
    changeSchema: <T>(work: (writer: SchemaWriter) => Promise<T>) =>
      run(async (trx) => {
        const answer: { rows: { taken: boolean }[] } = await trx.raw(LOCK);
        if (answer.rows[0]?.taken !== true) {
          throw new AdapterError('busy', 'another schema change is running');
        }
        await trx.raw(NO_TIME_LIMIT);
        return work(schemaWriter(trx));
      }),
    readRecords: <T>(work: (reader: RecordReader) => Promise<T>) =>
      run((trx) => work(recordReader(trx)), snapshot),
    writeRecords: <T>(work: (writer: RecordWriter) => Promise<T>) =>
      repeated((trx) => work(recordWriter(trx))),
    close: () => db.destroy(),
  };
}

export interface ConnectionOptions {
  /** The most connections this process opens. */
  readonly pool?: number;
  /** After this time a statement is stopped, except in a schema change. */
  readonly statementSeconds?: number;
}

export function createPostgresAdapter(
  url: string,
  { pool = 10, statementSeconds = 15 }: ConnectionOptions = {},
): Adapter {
  return adapterFor(
    knex({
      client: 'pg',
      connection: {
        connectionString: url,
        statement_timeout: statementSeconds * 1000,
        connectionTimeoutMillis: CONNECTION_WAIT_MS,
      },
      pool: { min: 0, max: pool },
      acquireConnectionTimeout: CONNECTION_WAIT_MS,
    }),
    pool,
  );
}
