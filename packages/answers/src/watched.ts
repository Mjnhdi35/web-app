import type { Adapter, RecordWriter } from '@web-app/database';

/** The tables that one transaction wrote, by name. */
export interface Written {
  /** Each table that got, changed or lost records by name. */
  readonly tables: ReadonlySet<string>;
  /** Those that lost records, which may change others through their foreign keys. */
  readonly emptied: ReadonlySet<string>;
}

function noting(writer: RecordWriter, tables: Set<string>, emptied: Set<string>): RecordWriter {
  return {
    ...writer,
    insert(table, record) {
      tables.add(table.name);
      return writer.insert(table, record);
    },
    insertMany(table, rows) {
      tables.add(table.name);
      return writer.insertMany(table, rows);
    },
    update(table, filter, values) {
      tables.add(table.name);
      return writer.update(table, filter, values);
    },
    delete(table, filter) {
      tables.add(table.name);
      emptied.add(table.name);
      return writer.delete(table, filter);
    },
  };
}

/**
 * The adapter, telling after each commit what was written. Here and not in each service, so that
 * no write can be forgotten; who wrote gets an answer only when `written` has ended.
 */
export function watched(adapter: Adapter, written: (what: Written) => Promise<unknown>): Adapter {
  return {
    ...adapter,
    writeRecords: async (work) => {
      let tables = new Set<string>();
      let emptied = new Set<string>();
      const result = await adapter.writeRecords((writer) => {
        // The work runs again after a collision, and may then write other tables.
        tables = new Set();
        emptied = new Set();
        return work(noting(writer, tables, emptied));
      });
      if (tables.size > 0) await written({ tables, emptied });
      return result;
    },
  };
}
