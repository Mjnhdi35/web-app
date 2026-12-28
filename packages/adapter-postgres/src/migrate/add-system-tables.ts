import {
  CHECKS,
  FIELD_OPTIONS,
  FIELDS,
  ID_FIELD,
  INDEX_FIELDS,
  INDEXES,
  LINKS,
  RELATIONS,
  TABLES,
  type Row,
  type TableModel,
} from '@web-app/core';
import type { Knex } from 'knex';
import { createSystemTables } from '../schema/create-tables.ts';
import { loadTable } from '../schema/load-table.ts';

export type Records = Readonly<Record<string, readonly Row[]>>;

/** The order in which records can refer to each other. */
const DEFINITIONS = [
  TABLES,
  FIELDS,
  FIELD_OPTIONS,
  RELATIONS,
  LINKS,
  INDEXES,
  INDEX_FIELDS,
  CHECKS,
];

const references: Readonly<Record<string, string>> = {
  table_id: TABLES,
  target_table_id: TABLES,
  field_id: FIELDS,
  near_relation_id: RELATIONS,
  far_relation_id: RELATIONS,
  index_id: INDEXES,
};

/**
 * Creates system tables in a database that is already in use. The ids in `added` only
 * link its records to each other: user tables may hold those numbers, so the database
 * gives new ones, and the names of constraints and indexes follow those.
 */
export async function addSystemTables(db: Knex, existing: Records, added: Records): Promise<void> {
  const ids = new Map<string, number>([[`${FIELDS}:${String(ID_FIELD)}`, ID_FIELD]]);
  const idFor = (kind: string, id: unknown) => {
    const found = ids.get(`${kind}:${String(id)}`);
    if (found === undefined) throw new Error(`${kind}: no record ${String(id)}`);
    return found;
  };
  // A table added to a database in use has another id than the one it was described with.
  const idIn = async (kind: string, where: Row): Promise<number> => {
    const row: unknown = await db(kind).where(where).first('id');
    if (typeof row !== 'object' || row === null || !('id' in row)) {
      throw new Error(`${kind}: no record ${String(where['name'])}`);
    }
    return Number(row.id);
  };
  for (const { id, name } of existing[TABLES] ?? []) {
    ids.set(`${TABLES}:${String(id)}`, await idIn(TABLES, { name }));
  }
  for (const { id, name, table_id } of existing[FIELDS] ?? []) {
    const where = { name, table_id: idFor(TABLES, table_id) };
    ids.set(`${FIELDS}:${String(id)}`, await idIn(FIELDS, where));
  }
  /** A check condition names its fields by id too. */
  const moved = (condition: unknown): unknown => {
    if (Array.isArray(condition)) return condition.map(moved);
    if (typeof condition !== 'object' || condition === null) return condition;
    return Object.fromEntries(
      Object.entries(condition).map(([key, value]) => [
        key,
        key === 'column_id' ? idFor(FIELDS, value) : moved(value),
      ]),
    );
  };

  for (const kind of DEFINITIONS) {
    for (const { id: described, ...rest } of added[kind] ?? []) {
      const record: Record<string, unknown> = { ...rest };
      if (kind === CHECKS) record['condition'] = JSON.stringify(moved(record['condition']));
      if (kind === FIELD_OPTIONS) record['value'] = JSON.stringify(record['value']);
      for (const [key, target] of Object.entries(references)) {
        const value = record[key];
        if (value !== undefined && value !== null) record[key] = idFor(target, value);
      }
      const inserted: unknown[] = await db(kind).insert(record).returning('id');
      const [row] = inserted;
      if (typeof row !== 'object' || row === null || !('id' in row)) {
        throw new Error(`${kind}: no id`);
      }
      ids.set(`${kind}:${String(described)}`, Number(row.id));
    }
  }

  const tables: TableModel[] = [];
  for (const { name } of added[TABLES] ?? []) {
    const definition = await loadTable(db, String(name));
    if (definition === undefined) throw new Error(`${String(name)}: not described`);
    tables.push({ ...definition, rows: [] });
  }
  await createSystemTables(db, tables);
}
