import {
  buildTable,
  COLUMNS,
  CONSTRAINT_COLUMNS,
  CONSTRAINTS,
  INDEX_COLUMNS,
  INDEXES,
  RELATIONS,
  SCHEMA_STATE,
  TABLES,
  type Row,
  type TableDefinition,
} from '@web-app/core';
import type { Knex } from 'knex';

function isRow(value: unknown): value is Row {
  return typeof value === 'object' && value !== null;
}

/** What a query answers is not known until it is looked at. */
export async function selectRows(query: PromiseLike<unknown>, table: string): Promise<Row[]> {
  const rows: unknown = await query;
  if (!Array.isArray(rows) || !rows.every(isRow)) throw new Error(`${table}: expected records`);
  return rows;
}

/** The keys looked up here are names and ids. */
function toKey(value: unknown): string | number {
  if (typeof value === 'string' || typeof value === 'number') return value;
  throw new Error(`invalid key ${typeof value}`);
}

/**
 * Reads the records of one table through indexed keys. Call it inside a transaction with
 * one snapshot, so that the records belong together.
 */
export async function loadTable(db: Knex, name: string): Promise<TableDefinition | undefined> {
  const where = async (table: string, column: string, values: unknown[]): Promise<Row[]> =>
    values.length === 0
      ? []
      : selectRows(db(table).whereIn(column, values.map(toKey)).orderBy('id'), table);
  const valuesOf = (rows: Row[], key: string) =>
    [...new Set(rows.map((row) => row[key]))].filter((value) => value !== null);

  const [table] = await where(TABLES, 'name', [name]);
  if (table === undefined) return undefined;
  const columns = await where(COLUMNS, 'table_id', [table['id']]);
  const constraints = await where(CONSTRAINTS, 'table_id', [table['id']]);
  const links = await where(CONSTRAINT_COLUMNS, 'constraint_id', valuesOf(constraints, 'id'));
  const indexes = await where(INDEXES, 'table_id', [table['id']]);
  const indexColumns = await where(INDEX_COLUMNS, 'index_id', valuesOf(indexes, 'id'));
  const relations = await where(RELATIONS, 'table_id', [table['id']]);
  const relationKeys = valuesOf(
    relations.flatMap((r) => [{ id: r['constraint_id'] }, { id: r['through_constraint_id'] }]),
    'id',
  );
  const relationConstraints = await where(CONSTRAINTS, 'id', relationKeys);
  const relationLinks = await where(CONSTRAINT_COLUMNS, 'constraint_id', relationKeys);
  const tableIds = [
    ...valuesOf(constraints, 'referenced_table_id'),
    ...valuesOf(relationConstraints, 'referenced_table_id'),
    ...valuesOf(relationConstraints, 'table_id'),
  ];
  const columnIds = [
    ...valuesOf(links, 'referenced_column_id'),
    ...valuesOf(relationLinks, 'column_id'),
  ];
  return buildTable({
    table,
    columns,
    constraints,
    constraintColumns: links,
    indexes,
    indexColumns,
    relations,
    relationConstraints,
    relationLinks,
    referencedTables: await where(TABLES, 'id', tableIds),
    referencedColumns: await where(COLUMNS, 'id', columnIds),
  });
}

/** Two indexed lookups in one statement. A table without a state row is at version 0. */
export async function tableVersion(db: Knex, name: string): Promise<string | undefined> {
  const row: unknown = await db({ t: TABLES })
    .leftJoin({ s: SCHEMA_STATE }, 's.table_id', 't.id')
    .where('t.name', name)
    .first('t.id', 's.version');
  if (!isRow(row)) return undefined;
  return `${String(toKey(row['id']))}:${String(toKey(row['version'] ?? 0))}`;
}
