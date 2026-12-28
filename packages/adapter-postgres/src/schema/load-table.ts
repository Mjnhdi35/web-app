import {
  buildTable,
  CHECKS,
  FIELD_OPTIONS,
  FIELDS,
  INDEX_FIELDS,
  INDEXES,
  LINKS,
  RELATIONS,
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
  const fields = await where(FIELDS, 'table_id', [table['id']]);
  const fieldIds = valuesOf(fields, 'id');
  const indexes = await where(INDEXES, 'table_id', [table['id']]);
  const relations = await where(RELATIONS, 'field_id', fieldIds);
  const incoming = await where(RELATIONS, 'target_table_id', [table['id']]);
  const links = await where(LINKS, 'near_relation_id', valuesOf(incoming, 'id'));
  const farRelations = await where(RELATIONS, 'id', valuesOf(links, 'far_relation_id'));
  const otherFields = await where(
    FIELDS,
    'id',
    valuesOf([...incoming, ...farRelations], 'field_id'),
  );
  const otherTables = await where(TABLES, 'id', [
    ...new Set([
      ...valuesOf([...relations, ...farRelations], 'target_table_id'),
      ...valuesOf(otherFields, 'table_id'),
    ]),
  ]);
  return buildTable({
    table,
    fields,
    options: await where(FIELD_OPTIONS, 'field_id', fieldIds),
    relations,
    incoming,
    links,
    farRelations,
    indexes,
    indexFields: await where(INDEX_FIELDS, 'index_id', valuesOf(indexes, 'id')),
    checks: await where(CHECKS, 'table_id', [table['id']]),
    otherFields,
    otherTables: otherTables.filter((row) => row['id'] !== table['id']),
  });
}

/** One indexed lookup. */
export async function tableVersion(db: Knex, name: string): Promise<string | undefined> {
  const row: unknown = await db(TABLES).where('name', name).first('id', 'version');
  if (!isRow(row)) return undefined;
  return `${String(toKey(row['id']))}:${String(toKey(row['version']))}`;
}
