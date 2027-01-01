import type { SysIndex, SysIndexField } from '@web-app/validation';
import type { SchemaWriter } from '../database/adapter.ts';
import { FIELDS, ID_FIELD, INDEX_FIELDS, INDEXES, names } from '../metadata/system-tables.ts';
import type { SystemTables } from './site.ts';
import { fieldIds } from './stored-fields.ts';

/** A flag on the field when it can say it all, records of an index when it cannot. */
export async function addIndex(
  writer: SchemaWriter,
  system: SystemTables,
  table: { id: number; name: string },
  columns: readonly { name: string; descending: boolean }[],
  unique: boolean,
): Promise<void> {
  const idFor = await fieldIds(writer, table.id);
  const [first] = columns;
  if (first !== undefined && columns.length === 1 && !first.descending) {
    const id = idFor(first.name);
    await writer.update(system(FIELDS), { id }, { [unique ? 'is_unique' : 'is_indexed']: true });
    if (unique) {
      const name = names.uniqueField(id);
      await writer.addConstraint(table.name, { kind: 'unique', name, columns: [first.name] });
    } else {
      const name = names.indexedField(id);
      await writer.createIndex(table.name, { name, is_unique: unique, columns });
    }
    return;
  }
  const indexId = await writer.insert(system(INDEXES), {
    table_id: table.id,
    is_unique: unique,
  } satisfies Omit<SysIndex, 'id'>);
  for (const [position, column] of columns.entries()) {
    const fieldId = idFor(column.name);
    await writer.insert(system(INDEX_FIELDS), {
      index_id: indexId,
      field_id: fieldId === ID_FIELD ? null : fieldId,
      position: position + 1,
      descending: column.descending,
    } satisfies Omit<SysIndexField, 'id'>);
  }
  const name = names.index(indexId);
  if (unique) {
    const own = columns.map((c) => c.name);
    await writer.addConstraint(table.name, { kind: 'unique', name, columns: own });
  } else await writer.createIndex(table.name, { name, is_unique: unique, columns });
}

/** The id inside a name such as `sys_f12_key`. */
export const idIn = (name: string) => Number(/\d+/.exec(name)?.[0]);
