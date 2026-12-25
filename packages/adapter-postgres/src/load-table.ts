import type { Knex } from 'knex';
import { columnOf, COLUMNS, TABLES, type TableDefinition } from '@web-app/core';

/** One statement, so the table and its columns come from the same snapshot. */
export async function loadTable(db: Knex, name: string): Promise<TableDefinition | undefined> {
  const rows: Record<string, unknown>[] = await db({ t: TABLES })
    .leftJoin({ c: COLUMNS }, 'c.table_id', 't.id')
    .leftJoin({ r: TABLES }, 'r.id', 'c.references_table_id')
    .where('t.name', name)
    .orderBy('c.id')
    .select('c.name', 'c.type', 'c.nullable', 'c.references_table_id', {
      reference_name: 'r.name',
    });
  if (rows.length === 0) return undefined;
  const targets = new Map(rows.map((row) => [row['references_table_id'], row['reference_name']]));
  return {
    name,
    // A table without columns still yields one row, with every column field empty.
    columns: rows.filter((row) => row['name'] !== null).map((row) => columnOf(row, targets)),
  };
}
