import {
  buildTable,
  COLUMNS,
  CONSTRAINT_COLUMNS,
  CONSTRAINTS,
  INDEX_COLUMNS,
  INDEXES,
  TABLES,
  type Row,
  type TableDefinition,
} from '@web-app/core';
import type { Knex } from 'knex';

function isRow(value: unknown): value is Row {
  return typeof value === 'object' && value !== null;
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
  const where = async (table: string, column: string, values: unknown[]): Promise<Row[]> => {
    if (values.length === 0) return [];
    const rows: unknown = await db(table).whereIn(column, values.map(toKey)).orderBy('id');
    if (!Array.isArray(rows) || !rows.every(isRow)) throw new Error(`${table}: expected records`);
    return rows;
  };
  const valuesOf = (rows: Row[], key: string) =>
    [...new Set(rows.map((row) => row[key]))].filter((value) => value !== null);

  const [table] = await where(TABLES, 'name', [name]);
  if (table === undefined) return undefined;
  const columns = await where(COLUMNS, 'table_id', [table['id']]);
  const constraints = await where(CONSTRAINTS, 'table_id', [table['id']]);
  const links = await where(CONSTRAINT_COLUMNS, 'constraint_id', valuesOf(constraints, 'id'));
  const indexes = await where(INDEXES, 'table_id', [table['id']]);
  const indexColumns = await where(INDEX_COLUMNS, 'index_id', valuesOf(indexes, 'id'));
  return buildTable({
    table,
    columns,
    constraints,
    constraintColumns: links,
    indexes,
    indexColumns,
    referencedTables: await where(TABLES, 'id', valuesOf(constraints, 'referenced_table_id')),
    referencedColumns: await where(COLUMNS, 'id', valuesOf(links, 'referenced_column_id')),
  });
}
