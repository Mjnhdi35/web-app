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
import { createSystemTables } from './bootstrap.ts';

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
  // A record of an earlier migration keeps the id it was described with.
  for (const table of existing[TABLES] ?? []) {
    ids.set(`${TABLES}:${String(table['id'])}`, Number(table['id']));
  }
  const idFor = (kind: string, id: unknown) => {
    const found = ids.get(`${kind}:${String(id)}`);
    if (found === undefined) throw new Error(`${kind}: no record ${String(id)}`);
    return found;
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
      if (record['condition'] !== undefined) throw new Error(`${kind}: checks are not supported`);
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
