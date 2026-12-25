import type { Filter, RecordWriter } from '@web-app/core';
import type { Knex } from 'knex';
import { toDriver } from './bootstrap.ts';
import { toAdapterError } from './errors.ts';
import { selectRows } from './load-table.ts';
import { applyFilter } from './where.ts';

export function recordWriter(db: Knex): RecordWriter {
  const ids = async (table: string, query: Knex.QueryBuilder): Promise<number[]> => {
    try {
      const rows = await selectRows(query, table);
      return rows.map((row) => Number(row['id'])).sort((a, b) => a - b);
    } catch (error) {
      throw toAdapterError(error);
    }
  };
  const matching = (table: string, filter: Filter) =>
    db(table).where((query) => {
      applyFilter(query, filter);
    });

  return {
    insert: async (table, record) => {
      const [id] = await ids(
        table.name,
        db(table.name).insert(toDriver(table, record)).returning('id'),
      );
      return Number(id);
    },
    update: (table, filter, values) =>
      ids(table.name, matching(table.name, filter).update(toDriver(table, values)).returning('id')),
    delete: (table, filter) =>
      ids(table.name, matching(table.name, filter).delete().returning('id')),
  };
}
