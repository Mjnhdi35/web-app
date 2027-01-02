import {
  AdapterError,
  type AdapterErrorKind,
  type Filter,
  type Row,
  type TableDefinition,
} from '@web-app/model';
import type { RecordId, RecordReader, RecordWriter, Selection } from '@web-app/database';
import type { Knex } from 'knex';
import { toDriver } from '../schema/create-tables.ts';
import { toAdapterError } from '../errors.ts';
import { raiseRevision } from '../revision.ts';
import { selectRows } from '../schema/load-table.ts';
import { applyCondition } from './where.ts';

/** The most parameters one statement of the PostgreSQL protocol carries. */
const MAX_PARAMETERS = 65_535;

/** No row is to blame for these, so looking for it would only repeat them. */
const notByValues = new Set<AdapterErrorKind>(['collision', 'timeout', 'unavailable']);

const atRow = (error: unknown, row: number): unknown =>
  error instanceof AdapterError
    ? new AdapterError(error.kind, error.message, {
        constraint: error.constraint,
        column: error.column,
        row,
      })
    : error;

function idIn(row: Row): RecordId {
  const { id } = row;
  if (typeof id === 'string' || typeof id === 'number') return id;
  throw new Error('a record came back without its id');
}

const withTextTimes = (row: Row): Row =>
  Object.fromEntries(
    Object.entries(row).map(([key, value]) => [
      key,
      value instanceof Date ? value.toISOString() : value,
    ]),
  );

/** One table has ids of one type, so a number never meets a UUID here. */
const byId = (a: RecordId, b: RecordId) =>
  typeof a === 'number' && typeof b === 'number' ? a - b : String(a) < String(b) ? -1 : 1;

export function recordWriter(db: Knex): RecordWriter {
  const ids = async (table: string, query: Knex.QueryBuilder): Promise<RecordId[]> => {
    try {
      const rows = await selectRows(query, table);
      return rows.map(idIn).sort(byId);
    } catch (error) {
      throw toAdapterError(error);
    }
  };
  const insertOne = async (table: TableDefinition, record: Row): Promise<RecordId> => {
    const [id] = await ids(
      table.name,
      db(table.name).insert(toDriver(table, record)).returning('id'),
    );
    if (id === undefined) throw new Error(`${table.name}: no id came back`);
    return id;
  };
  /** `first` is the index of the first of these rows among all that were given. */
  const insertPart = async (
    table: TableDefinition,
    rows: readonly Row[],
    first: number,
  ): Promise<RecordId[]> => {
    // A statement cannot insert several rows that all name no column.
    if (rows.length > 1 && rows.some((row) => Object.keys(row).length > 0)) {
      try {
        // A savepoint, so that the rows can be tried again when one of them is refused.
        return await db.transaction((savepoint) =>
          // The identity numbers the rows as listed, so sorted ids are in the order of the rows.
          ids(
            table.name,
            savepoint(table.name)
              .insert(rows.map((row) => toDriver(table, row)))
              .returning('id'),
          ),
        );
      } catch (error) {
        if (!(error instanceof AdapterError) || notByValues.has(error.kind)) throw error;
      }
    }
    // One by one, which finds the refused row: the statement above does not name it.
    const made: RecordId[] = [];
    for (const [index, row] of rows.entries()) {
      try {
        made.push(await insertOne(table, row));
      } catch (error) {
        throw atRow(error, first + index);
      }
    }
    return made;
  };
  const matching = (table: string, filter: Filter) =>
    db(table).where((query) => {
      applyCondition(query, filter, table);
    });

  return {
    raiseRevision: () => raiseRevision(db),
    insert: async (table, record) => Number(await insertOne(table, record)),
    insertMany: async (table, rows) => {
      const size = Math.floor(MAX_PARAMETERS / Math.max(1, table.columns.length));
      const made: RecordId[] = [];
      for (let start = 0; start < rows.length; start += size) {
        made.push(...(await insertPart(table, rows.slice(start, start + size), start)));
      }
      return made;
    },
    update: (table, filter, values) =>
      ids(table.name, matching(table.name, filter).update(toDriver(table, values)).returning('id')),
    delete: (table, filter) =>
      ids(table.name, matching(table.name, filter).delete().returning('id')),
    matching: (table, filter) => ids(table.name, matching(table.name, filter).select('id')),
    holdFirst: async (table, filter, by) => {
      const query = matching(table.name, filter).orderBy(by).limit(1).forUpdate().skipLocked();
      try {
        const [row] = await selectRows(query, table.name);
        return row === undefined ? undefined : withTextTimes(row);
      } catch (error) {
        throw toAdapterError(error);
      }
    },
  };
}

// No column can have this name: ours start with a letter.
const PLACE = '_place';

/** Numbers the records that share a value, and keeps the first of each. */
function firstPerValue(
  db: Knex,
  found: Knex.QueryBuilder,
  {
    columns,
    sort,
    column,
    limit,
  }: Pick<Selection, 'columns' | 'sort'> & NonNullable<Selection['perValue']>,
): Knex.QueryBuilder {
  const order = sort.map(({ descending }) => `?? ${descending ? 'desc' : 'asc'}`).join(', ');
  const names = [column, ...sort.map((by) => by.column)].map((name) => `r.${name}`);
  const numbered = found
    .select(
      db.raw(`row_number() over (partition by ?? order by ${order}) as ??`, [...names, PLACE]),
    )
    .as('n');
  return db
    .select(columns.map((name) => `n.${name}`))
    .from(numbered)
    .where(`n.${PLACE}`, '<=', limit)
    .orderBy([`n.${column}`, `n.${PLACE}`]);
}

/**
 * Dates and times leave the database as text. The driver reads a date as midnight here, which can
 * name another day elsewhere, and drops what a time holds beyond the millisecond, by which the
 * next page would repeat or skip records.
 */
function asText(db: Knex, table: TableDefinition, name: string): Knex.Raw | string {
  const column = `r.${name}`;
  const type = table.columns.find((c) => c.name === name)?.type;
  if (type === 'date') return db.raw('??::text as ??', [column, name]);
  if (type !== 'datetime') return column;
  const form = 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"';
  return db.raw(`to_char(?? at time zone 'UTC', '${form}') as ??`, [column, name]);
}

/** Without microseconds where there are none, as the API always wrote times. */
function withShortTimes({ columns }: TableDefinition, row: Row): Row {
  const short = { ...row };
  for (const { name, type } of columns) {
    const value = row[name];
    if (type === 'datetime' && typeof value === 'string') short[name] = value.replace(/000Z$/, 'Z');
  }
  return short;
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
    select: async (table, { columns, condition, sort, limit, offset, perValue }) => {
      const selected = columns.map((name) => asText(db, table, name));
      const found = db({ r: table.name }).select(selected);
      if (condition !== undefined) {
        void found.where((inner) => {
          applyCondition(inner, condition, 'r');
        });
      }
      const query = (
        perValue === undefined
          ? found.orderBy(
              sort.map(({ column, descending }) => ({
                column: `r.${column}`,
                order: descending ? 'desc' : 'asc',
              })),
            )
          : firstPerValue(db, found, { columns, sort, ...perValue })
      )
        .limit(limit)
        .offset(offset);
      try {
        const rows = await selectRows(query, table.name);
        return rows.map((row) => withShortTimes(table, row));
      } catch (error) {
        throw toAdapterError(error);
      }
    },
  };
}
