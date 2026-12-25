import type { ColumnModel, SchemaReader, SchemaWriter } from '@web-app/core';
import type { Knex } from 'knex';
import { sqlType, toDriver } from './bootstrap.ts';
import { loadTable, selectRows } from './load-table.ts';

/** DDL takes no parameters, so a default is written into the statement, quoted by Knex. */
function columnSql(db: Knex, column: ColumnModel): string {
  const parts = [db.raw('??', [column.name]).toQuery(), sqlType(column)];
  if (column.default !== null) {
    // Text is written as it is, except in a JSON column, where it needs its own quotes.
    const value =
      typeof column.default === 'string' && column.type !== 'json'
        ? column.default
        : JSON.stringify(column.default);
    parts.push(`default ${db.raw('?', [value]).toQuery()}`);
  }
  if (!column.nullable) parts.push('not null');
  return parts.join(' ');
}

/** Runs finished SQL: a "?" inside a quoted value must not be read as a parameter. */
async function execute(db: Knex, sql: string): Promise<void> {
  await db.raw(sql.replaceAll('?', '\\?'), []);
}

export function schemaReader(db: Knex): SchemaReader {
  return {
    loadTable: (name) => loadTable(db, name),
    find: (table, where) => selectRows(db(table).where(where).orderBy('id'), table),
    countRows: async (table, column) => {
      const rows = await selectRows(db(table).count({ count: column ?? '*' }), table);
      return Number(rows[0]?.['count']);
    },
  };
}

export function schemaWriter(db: Knex): SchemaWriter {
  const alter = (table: string, rest: string) =>
    execute(db, `${db.raw('alter table ??', [table]).toQuery()} ${rest}`);
  return {
    ...schemaReader(db),
    insert: async (table, record) => {
      const rows = await selectRows(
        db(table.name).insert(toDriver(table, record)).returning('id'),
        table.name,
      );
      return Number(rows[0]?.['id']);
    },
    update: async (table, where, values) => {
      await db(table.name).where(where).update(toDriver(table, values));
    },
    remove: async (table, where) => {
      await db(table).where(where).delete();
    },
    createTable: async (name, columns, primaryKey) => {
      const parts = columns.map((column) => columnSql(db, column));
      const identity = columns.filter((column) => column.identity).map((column) => column.name);
      parts.push(db.raw('constraint ?? primary key (??)', [primaryKey, identity]).toQuery());
      await execute(db, `${db.raw('create table ??', [name]).toQuery()} (${parts.join(', ')})`);
    },
    renameTable: (from, to) => alter(from, db.raw('rename to ??', [to]).toQuery()),
    dropTable: (name) => execute(db, db.raw('drop table ??', [name]).toQuery()),
    addColumn: (table, column) => alter(table, `add column ${columnSql(db, column)}`),
    renameColumn: (table, from, to) =>
      alter(table, db.raw('rename column ?? to ??', [from, to]).toQuery()),
    dropColumn: (table, column) => alter(table, db.raw('drop column ??', [column]).toQuery()),
  };
}
