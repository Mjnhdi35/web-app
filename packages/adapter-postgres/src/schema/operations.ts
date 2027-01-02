import { type ColumnModel, keepsStorage } from '@web-app/model';
import type { SchemaReader, SchemaWriter } from '@web-app/database';
import type { Knex } from 'knex';
import { raiseRevision } from '../revision.ts';
import { addConstraint, createIndex, sqlType, toDriver } from './create-tables.ts';
import { conditionSql, literal } from '../records/condition.ts';
import { loadTable, selectRows } from './load-table.ts';

/** DDL takes no parameters, so a default is written into the statement, quoted by Knex. */
function defaultSql(db: Knex, column: ColumnModel): string {
  // Text is written as it is, except in a JSON column, where it needs its own quotes.
  const value =
    typeof column.default === 'string' && column.type !== 'json'
      ? column.default
      : JSON.stringify(column.default);
  return literal(db, value);
}

function columnSql(db: Knex, column: ColumnModel): string {
  const parts = [db.raw('??', [column.name]).toQuery(), sqlType(column)];
  if (column.default !== null) parts.push(`default ${defaultSql(db, column)}`);
  if (!column.is_nullable) parts.push('not null');
  return parts.join(' ');
}

async function execute(db: Knex, sql: string): Promise<void> {
  await db.raw(sql);
}

export function schemaReader(db: Knex): SchemaReader {
  const count = async (table: string, sql: string, bindings: (string | string[])[] = []) => {
    const answer: { rows: { count: unknown }[] } = await db.raw(sql, bindings);
    const value = Number(answer.rows[0]?.count);
    if (!Number.isInteger(value)) throw new Error(`${table}: expected a count`);
    return value;
  };
  return {
    countDuplicates: (table, columns) => {
      const present = columns.map((c) => db.raw('?? is not null', [c]).toQuery()).join(' and ');
      return count(
        table,
        `select coalesce(sum(n - 1), 0) as count from
           (select count(*) as n from ?? where ${present} group by ?? having count(*) > 1) as g`,
        [table, [...columns]],
      );
    },
    countFailing: (table, condition) => {
      const from = db.raw('select count(*) as count from ??', [table]).toQuery();
      return count(table, `${from} where not (${conditionSql(db, condition)})`);
    },
    countOrphans: (table, column, target) =>
      count(
        table,
        `select count(*) as count from ?? as s where s.?? is not null
           and not exists (select 1 from ?? as t where t.id = s.??)`,
        [table, column, target, column],
      ),
    countConversions: async (table, column, to) => {
      const definition = await loadTable(db, table);
      const from = definition?.columns.find((c) => c.name === column);
      if (from === undefined) throw new Error(`${table}.${column}: no such column`);
      // Type names are built from fixed words and checked numbers.
      const target = sqlType({ ...to, identity: false });
      const invalid = await count(
        table,
        `select count(*) as count from ??
           where ?? is not null and not pg_input_is_valid(??::text, ?)`,
        [table, column, column, target],
      );
      if (invalid > 0) return { invalid, lossy: 0 };
      const back = sqlType({ ...from, identity: false });
      const lossy = await count(
        table,
        `select count(*) as count from ??
           where ?? is not null and ??::text::${target}::text::${back} is distinct from ??`,
        [table, column, column, column],
      );
      return { invalid, lossy };
    },
    loadTable: (name) => loadTable(db, name),
    find: (table, where) => selectRows(db(table).where(where).orderBy('id'), table),
    latest: async (table, where) => {
      const [row] = await selectRows(db(table).where(where).orderBy('id', 'desc').limit(1), table);
      return row;
    },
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
    raiseRevision: () => raiseRevision(db),
    lockTables: async (names) => {
      for (const name of names) {
        const answer: { rows: { found: boolean }[] } = await db.raw(
          // A sequence or index may hold the name a new table asks for, and cannot be locked.
          `select exists (select 1 from pg_class
             where oid = to_regclass(quote_ident(?)) and relkind in ('r', 'p')) as found`,
          [name],
        );
        if (answer.rows[0]?.found === true) {
          await db.raw('lock table ?? in access exclusive mode', [name]);
        }
      }
    },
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
    alterColumn: async (table, from, to) => {
      const name = db.raw('??', [to.name]).toQuery();
      const retyped = sqlType(from) !== sqlType(to);
      // The old default may not fit the new type, so it goes first and comes back after.
      if (from.default !== null) await alter(table, `alter column ${name} drop default`);
      if (retyped) {
        const type = sqlType(to);
        // Without USING the database can keep the stored values.
        const using = keepsStorage(from, to) ? '' : ` using ${name}::text::${type}`;
        await alter(table, `alter column ${name} type ${type}${using}`);
      }
      if (to.default !== null) {
        await alter(table, `alter column ${name} set default ${defaultSql(db, to)}`);
      }
      if (from.is_nullable !== to.is_nullable) {
        await alter(table, `alter column ${name} ${to.is_nullable ? 'drop' : 'set'} not null`);
      }
    },
    addConstraint: (table, constraint) => addConstraint(db, table, constraint),
    dropConstraint: (table, name) => alter(table, db.raw('drop constraint ??', [name]).toQuery()),
    createIndex: (table, index) => createIndex(db, table, index),
    dropIndex: (name) => execute(db, db.raw('drop index ??', [name]).toQuery()),
  };
}
