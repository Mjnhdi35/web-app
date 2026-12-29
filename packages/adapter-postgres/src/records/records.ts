import type { Filter, RecordReader, RecordWriter } from '@web-app/core';
import type { Knex } from 'knex';
import { toDriver } from '../schema/create-tables.ts';
import { toAdapterError } from '../errors.ts';
import { selectRows } from '../schema/load-table.ts';
import { applyCondition } from './where.ts';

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
      applyCondition(query, filter, table);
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
    matching: (table, filter) => ids(table.name, matching(table.name, filter).select('id')),
  };
}

export function recordReader(db: Knex): RecordReader {
  return {
    count: async (table, condition) => {
      const query = db({ r: table.name }).count({ total: '*' });
      if (condition !== undefined) {
        void query.where((inner) => {
          applyCondition(inner, condition, 'r');
        });
      }
      try {
        const [row] = await selectRows(query, table.name);
        return Number(row?.['total']);
      } catch (error) {
        throw toAdapterError(error);
      }
    },
    select: async (table, { columns, condition, sort, limit, offset }) => {
      // The driver reads a date as midnight here, which can name another day elsewhere.
      const selected = columns.map((name) =>
        table.columns.find((c) => c.name === name)?.type === 'date'
          ? db.raw('??::text as ??', [`r.${name}`, name])
          : `r.${name}`,
      );
      const query = db({ r: table.name })
        .select(selected)
        .orderBy(
          sort.map(({ column, descending }) => ({
            column: `r.${column}`,
            order: descending ? 'desc' : 'asc',
          })),
        )
        .limit(limit)
        .offset(offset);
      if (condition !== undefined) {
        void query.where((inner) => {
          applyCondition(inner, condition, 'r');
        });
      }
      try {
        const rows = await selectRows(query, table.name);
        return rows.map((row) =>
          Object.fromEntries(
            Object.entries(row).map(([key, value]) => [
              key,
              value instanceof Date ? value.toISOString() : value,
            ]),
          ),
        );
      } catch (error) {
        throw toAdapterError(error);
      }
    },
  };
}
