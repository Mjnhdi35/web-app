import { sysRelation } from '@web-app/validation';
import type { SchemaReader } from '@web-app/database';
import { FIELDS, RELATIONS, TABLES } from '@web-app/metadata';

/** The tables whose records the database changes itself when records of this table go. */
export async function reachedFrom(reader: SchemaReader, table: string): Promise<string[]> {
  const [start] = await reader.find(TABLES, { name: table });
  if (start === undefined) return [];
  const reached = new Map<number, string>();
  // Only a record that goes too takes others with it.
  const losing = new Set([Number(start['id'])]);
  // A set may grow while it is walked, and the walk then goes on.
  for (const target of losing) {
    for (const row of await reader.find(RELATIONS, { target_table_id: target })) {
      const { field_id, on_delete } = sysRelation.parse(row);
      if (on_delete !== 'cascade' && on_delete !== 'set_null') continue;
      const [field] = await reader.find(FIELDS, { id: field_id });
      const from = Number(field?.['table_id']);
      if (!reached.has(from)) {
        const [found] = await reader.find(TABLES, { id: from });
        reached.set(from, String(found?.['name']));
      }
      if (on_delete === 'cascade') losing.add(from);
    }
  }
  return [...reached.values()];
}
