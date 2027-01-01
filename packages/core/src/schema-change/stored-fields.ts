/** The records about tables and fields that the steps of a change write. */
import { fieldOptions, type SysField } from '@web-app/validation';
import type { SchemaWriter } from '../database/adapter.ts';
import { FIELDS, ID_FIELD, TABLES } from '../metadata/system-tables.ts';
import type { ColumnModel } from '../model/definition.ts';
import { SchemaError } from '../model/errors.ts';
import type { SystemTables } from './site.ts';

/** The settings that are set, for the one column that holds them. */
function optionsOf(column: ColumnModel) {
  const { length, precision, scale } = column;
  const { min = null, max = null, format = null, choices = null } = column;
  const { label = null, widget = null, auto = null } = column;
  const sizes = { length, precision, scale, default: column.default };
  const settings = { ...sizes, min, max, format, choices, label, widget, auto };
  return Object.fromEntries(Object.entries(settings).filter(([, value]) => value !== null));
}

export function fieldRecord(column: ColumnModel) {
  return {
    name: column.name,
    type: column.type,
    is_nullable: column.is_nullable,
    options: fieldOptions.parse(optionsOf(column)),
    description: column.description ?? null,
  } satisfies Partial<SysField>;
}

export async function insertField(
  writer: SchemaWriter,
  system: SystemTables,
  tableId: number,
  column: ColumnModel,
  position: number,
): Promise<void> {
  await writer.insert(system(FIELDS), {
    ...fieldRecord(column),
    table_id: tableId,
    position,
    is_unique: false,
    is_indexed: false,
    is_system: false,
    is_hidden: false,
  } satisfies Omit<SysField, 'id'>);
}

export async function idOf(writer: SchemaWriter, table: string): Promise<number> {
  const [record] = await writer.find(TABLES, { name: table });
  const id = record?.['id'];
  if (typeof id !== 'number') throw new SchemaError(`${table}: no table with that name`);
  return id;
}

export async function fieldIds(
  writer: SchemaWriter,
  tableId: number,
): Promise<(name: string) => number> {
  const fields = await writer.find(FIELDS, { table_id: tableId });
  return (name) => {
    if (name === 'id') return ID_FIELD;
    const id = fields.find((f) => f['name'] === name)?.['id'];
    if (typeof id !== 'number') throw new SchemaError(`${name}: no such column`);
    return id;
  };
}

/** There is no foreign key to do this (see the migration that added the column). */
export async function clearDisplayField(
  writer: SchemaWriter,
  system: SystemTables,
  tableId: number,
  column: string,
): Promise<void> {
  const id = (await fieldIds(writer, tableId))(column);
  await writer.update(
    system(TABLES),
    { id: tableId, display_field_id: id },
    {
      display_field_id: null,
    },
  );
}
