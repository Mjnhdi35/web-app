import type { SysRelation } from '@web-app/validation';
import { FIELDS, names, RELATIONS } from '../../metadata/system-tables.ts';
import { SchemaError } from '../../model/errors.ts';
import {
  changeable,
  columnIn,
  counted,
  inForeignKey,
  isIndexed,
  requireFreeName,
  type Draft,
  type DraftColumn,
  type DraftTable,
} from '../draft.ts';
import { fieldIds, idOf } from '../stored-fields.ts';
import { addIndex } from '../stored-indexes.ts';
import { verdict, type ChangeOf, type Kind } from './kind.ts';

type Relation = ChangeOf<'add_relation'>;

function checkColumn(
  change: Relation,
  table: DraftTable,
  target: DraftTable,
  column: DraftColumn,
): void {
  const where = `${change.table}.${change.column}`;
  const { type } = columnIn(target, change.target, 'id').model;
  if (column.model.type !== type) {
    throw new SchemaError(
      `${where}: a relation to ${change.target} needs a column of type ${type}`,
    );
  }
  if (inForeignKey(table, column)) {
    throw new SchemaError(`${where}: the column already has a relation`);
  }
  if (change.onDelete === 'set_null' && !column.model.is_nullable) {
    throw new SchemaError(`${where}: set_null needs a column that may be empty`);
  }
}

async function requireTargets(
  { reader }: Draft,
  change: Relation,
  table: DraftTable,
  target: DraftTable,
  column: DraftColumn,
): Promise<void> {
  if (table.origin === null || column.origin === null) return;
  const orphans =
    target.origin === null
      ? await reader.countRows(table.origin, column.origin)
      : await reader.countOrphans(table.origin, column.origin, target.origin);
  if (orphans > 0) {
    throw new SchemaError(
      `${change.table}.${change.column}: ${counted(orphans)} point at no ${change.target}`,
    );
  }
}

export const addRelation: Kind<'add_relation'> = {
  async plan(draft, change) {
    const table = await draft.existing(change.table);
    const target = await draft.existing(change.target);
    const column = changeable(table, change.table, change.column);
    checkColumn(change, table, target, column);
    requireFreeName(table, change.table, change.name);
    table.relations.add(change.name);
    if (change.reverseName !== undefined) {
      requireFreeName(target, change.target, change.reverseName);
      target.relations.add(change.reverseName);
    }
    await requireTargets(draft, change, table, target, column);
    const key = draft.nextKey();
    table.constraints.set(key, { kind: 'foreign_key', columns: [column], target });
    if (!isIndexed(table, column)) table.indexes.set(key, { columns: [column], plain: true });
    return verdict('scan');
  },

  async apply({ writer, system }, change) {
    const tableId = await idOf(writer, change.table);
    const targetId = await idOf(writer, change.target);
    const fieldId = (await fieldIds(writer, tableId))(change.column);
    const relationId = await writer.insert(system(RELATIONS), {
      field_id: fieldId,
      target_table_id: targetId,
      name: change.name,
      reverse_name: change.reverseName ?? null,
      on_delete: change.onDelete,
    } satisfies Omit<SysRelation, 'id'>);
    await writer.addConstraint(change.table, {
      kind: 'foreign_key',
      name: names.foreignKey(relationId),
      columns: [change.column],
      references: { table: change.target, columns: ['id'] },
      onDelete: change.onDelete,
    });
    // Reading the relation from the other side, and deleting there, searches this column.
    const [field] = await writer.find(FIELDS, { id: fieldId });
    if (field?.['is_indexed'] !== true) {
      const columns = [{ name: change.column, descending: false }];
      await addIndex(writer, system, { id: tableId, name: change.table }, columns, false);
    }
    return change.reverseName === undefined ? [tableId] : [tableId, targetId];
  },
};
