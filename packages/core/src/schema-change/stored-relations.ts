import type { SchemaWriter } from '../database/adapter.ts';
import { FIELDS, LINKS, RELATIONS } from '../metadata/system-tables.ts';
import type { Row } from '../model/definition.ts';
import { SchemaError } from '../model/errors.ts';
import { fieldIds } from './stored-fields.ts';

/** The tables whose definitions read these relations. */
export async function relatedTo(
  writer: SchemaWriter,
  relations: readonly Row[],
): Promise<number[]> {
  const tables: number[] = [];
  const sourceOf = async (relation: Row) => {
    const [field] = await writer.find(FIELDS, { id: Number(relation['field_id']) });
    return Number(field?.['table_id']);
  };
  for (const relation of relations) {
    tables.push(await sourceOf(relation), Number(relation['target_table_id']));
    const id = Number(relation['id']);
    for (const link of await writer.find(LINKS, { target_relation_id: id })) {
      const near = await writer.find(RELATIONS, { id: Number(link['source_relation_id']) });
      tables.push(...near.map((r) => Number(r['target_table_id'])));
    }
  }
  return tables;
}

export async function relationsOf(writer: SchemaWriter, tableId: number): Promise<Row[]> {
  const own: Row[] = [];
  for (const field of await writer.find(FIELDS, { table_id: tableId })) {
    own.push(...(await writer.find(RELATIONS, { field_id: Number(field['id']) })));
  }
  return own;
}

/** The tables whose definitions name this one or its columns. */
export async function dependents(writer: SchemaWriter, tableId: number): Promise<number[]> {
  return relatedTo(writer, [
    ...(await relationsOf(writer, tableId)),
    ...(await writer.find(RELATIONS, { target_table_id: tableId })),
  ]);
}

/** The relation of a junction table that starts at this column. */
export async function relationOn(writer: SchemaWriter, tableId: number, column: string) {
  const fieldId = (await fieldIds(writer, tableId))(column);
  const [relation] = await writer.find(RELATIONS, { field_id: fieldId });
  if (relation === undefined) throw new SchemaError(`${column}: the column has no relation`);
  return { id: Number(relation['id']), target: Number(relation['target_table_id']) };
}
