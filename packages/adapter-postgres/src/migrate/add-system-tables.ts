import {
  COLUMNS,
  CONSTRAINT_COLUMNS,
  CONSTRAINTS,
  INDEX_COLUMNS,
  INDEXES,
  TABLES,
  type Row,
  type TableModel,
} from '@web-app/core';
import type { Knex } from 'knex';
import { createSystemTables } from '../schema/create-tables.ts';

export type Records = Readonly<Record<string, readonly Row[]>>;

/**
 * Creates system tables in a database that is already in use. The ids in `added` only
 * link its records to each other: user tables may hold those numbers, so the database
 * gives new ones.
 */
export async function addSystemTables(
  db: Knex,
  model: readonly TableModel[],
  existing: Records,
  added: Records,
): Promise<void> {
  const names = new Set((added[TABLES] ?? []).map((table) => table['name']));
  const tables = model.filter((table) => names.has(table.name));
  // The new tables hold no records; their definitions are written below.
  await createSystemTables(
    db,
    tables.map((table) => ({ ...table, rows: [] })),
  );

  const ids = new Map<string, number>();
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
  const existingColumns = existing[COLUMNS] ?? [];
  const idFor = (kind: string, id: unknown) => {
    const found = ids.get(`${kind}:${String(id)}`);
    if (found === undefined) throw new Error(`${kind}: no record ${String(id)}`);
    return found;
  };
  for (const { id, name, table_id } of existingColumns) {
    const where = { name, table_id: idFor(TABLES, table_id) };
    ids.set(`${COLUMNS}:${String(id)}`, await idIn(COLUMNS, where));
  }
  /** A check condition names its columns by id too. */
  const moved = (condition: unknown): unknown => {
    if (Array.isArray(condition)) return condition.map(moved);
    if (typeof condition !== 'object' || condition === null) return condition;
    return Object.fromEntries(
      Object.entries(condition).map(([key, value]) => [
        key,
        key === 'column_id' ? idFor(COLUMNS, value) : moved(value),
      ]),
    );
  };
  const references: Readonly<Record<string, string>> = {
    table_id: TABLES,
    referenced_table_id: TABLES,
    column_id: COLUMNS,
    referenced_column_id: COLUMNS,
    constraint_id: CONSTRAINTS,
    index_id: INDEXES,
  };

  for (const kind of [TABLES, COLUMNS, CONSTRAINTS, CONSTRAINT_COLUMNS, INDEXES, INDEX_COLUMNS]) {
    for (const { id: described, ...rest } of added[kind] ?? []) {
      const record: Record<string, unknown> = { ...rest };
      if (record['condition'] !== undefined) {
        record['condition'] = JSON.stringify(moved(record['condition']));
      }
      for (const [key, target] of Object.entries(references)) {
        if (record[key] !== undefined) record[key] = idFor(target, record[key]);
      }
      const inserted: unknown[] = await db(kind).insert(record).returning('id');
      const [row] = inserted;
      if (typeof row !== 'object' || row === null || !('id' in row)) {
        throw new Error(`${kind}: no id`);
      }
      ids.set(`${kind}:${String(described)}`, Number(row.id));
    }
  }
}
