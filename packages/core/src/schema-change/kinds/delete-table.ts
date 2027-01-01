import { FIELDS, INDEXES, names, RELATIONS, TABLES } from '../../metadata/system-tables.ts';
import { SchemaError } from '../../model/errors.ts';
import { isAdded, type Draft, type DraftTable } from '../draft.ts';
import { idOf } from '../stored-fields.ts';
import { relatedTo, relationsOf } from '../stored-relations.ts';
import { verdict, type Kind } from './kind.ts';

/** A table whose present relation to this one the plan has not dropped. */
async function storedReference(
  draft: Draft,
  table: DraftTable,
  origin: string,
): Promise<string | undefined> {
  const { reader } = draft;
  const [own] = await reader.find(TABLES, { name: origin });
  const id = Number(own?.['id']);
  for (const relation of await reader.find(RELATIONS, { target_table_id: id })) {
    const [field] = await reader.find(FIELDS, { id: Number(relation['field_id']) });
    const [source] = await reader.find(TABLES, { id: Number(field?.['table_id']) });
    const sourceName = String(source?.['name']);
    const loaded = [...draft.tables.values()].find((t) => t?.origin === sourceName);
    const current = loaded ?? (await draft.find(sourceName));
    if (current !== table && current?.constraints.has(names.foreignKey(Number(relation['id'])))) {
      return sourceName;
    }
  }
  return undefined;
}

/** A table that the plan itself makes refer to this one. */
function addedReference(draft: Draft, table: DraftTable): string | undefined {
  for (const [name, other] of draft.tables) {
    const refers = [...(other?.constraints ?? [])].some(
      ([key, constraint]) => isAdded(key) && constraint.target === table,
    );
    if (other !== table && refers) return name;
  }
  return undefined;
}

export const deleteTable: Kind<'delete_table'> = {
  async plan(draft, change) {
    const table = await draft.existing(change.table);
    const { origin } = table;
    const stored = origin === null ? undefined : await storedReference(draft, table, origin);
    const source = stored ?? addedReference(draft, table);
    if (source !== undefined) {
      throw new SchemaError(`${change.table}: ${source} refers to it; drop that relation first`);
    }
    const lost = origin === null ? 0 : await draft.reader.countRows(origin);
    draft.tables.set(change.table, null);
    return verdict('instant', lost, true);
  },

  async apply({ writer }, change) {
    const tableId = await idOf(writer, change.table);
    const related = await relatedTo(writer, await relationsOf(writer, tableId));
    await writer.dropTable(change.table);
    // Indexes go first: they hold on to field records.
    await writer.remove(INDEXES, { table_id: tableId });
    await writer.remove(TABLES, { id: tableId });
    return related;
  },
};
